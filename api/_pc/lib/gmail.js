import { ImapFlow } from 'imapflow'
import { simpleParser } from 'mailparser'

// Strip quoted reply history + common separators so the AI sees only the new text.
function stripQuoted(text) {
  if (!text) return ''
  let t = String(text)
  t = t.split(/\n\s*On .+ wrote:/)[0]
  t = t.split(/\n-{2,}\s*Original Message\s*-{2,}/i)[0]
  t = t.split(/\n_{5,}/)[0]
  t = t.split(/\nFrom:\s.+\nSent:/)[0]
  t = t.split('\n').filter((l) => !l.trim().startsWith('>')).join('\n')
  return t.trim().slice(0, 2000)
}

// Gmail keeps every message (inbox + any folder/label) in "All Mail", so search
// there to see emails the user has filed away, not just the inbox.
async function allMailPath(client) {
  try {
    const list = await client.list()
    const all = list.find((m) => m.specialUse === '\\All' || /all mail/i.test(m.path))
    return all?.path || 'INBOX'
  } catch { return 'INBOX' }
}

// Search ALL mail (inbox + folders) for emails matching a query (sender, subject
// or body), so the assistant can look things up. Returns [{ from, subject, date, text }].
export async function searchInbox({ query, days = 45, limit = 8 } = {}) {
  if (!process.env.GMAIL_USER || !process.env.GMAIL_APP_PASSWORD) return []
  const client = new ImapFlow({
    host: 'imap.gmail.com', port: 993, secure: true,
    auth: { user: process.env.GMAIL_USER, pass: process.env.GMAIL_APP_PASSWORD }, logger: false,
  })
  const out = []
  try {
    await client.connect()
    const lock = await client.getMailboxLock(await allMailPath(client))
    try {
      const since = new Date(Date.now() - days * 86400000)
      const criteria = query ? { since, text: String(query) } : { since }
      let uids = await client.search(criteria, { uid: true })
      if (!uids?.length) return []
      uids = uids.slice(-limit) // most recent matches
      for await (const msg of client.fetch(uids, { uid: true, envelope: true, source: true }, { uid: true })) {
        let text = ''
        try { const parsed = await simpleParser(msg.source); text = (parsed.text || parsed.subject || '').replace(/\n{3,}/g, '\n\n').trim().slice(0, 1200) } catch { /* skip */ }
        const from = msg.envelope?.from?.[0]
        out.push({ from: from?.address || '', fromName: from?.name || '', subject: msg.envelope?.subject || '', date: msg.envelope?.date || null, text })
      }
      out.sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0))
    } finally { lock.release() }
  } catch { /* best effort */ } finally { await client.logout().catch(() => {}) }
  return out
}

// Fetch recent inbound emails from addresses in `customerEmails` (a lowercased
// Set). Two-phase: cheap envelope scan to find matches, then bodies only for
// those. Returns [{ from, subject, date, text }]. Best-effort: never throws.
export async function fetchCustomerEmails(customerEmails, { days = 10 } = {}) {
  if (!process.env.GMAIL_USER || !process.env.GMAIL_APP_PASSWORD || !customerEmails?.size) return []
  const client = new ImapFlow({
    host: 'imap.gmail.com', port: 993, secure: true,
    auth: { user: process.env.GMAIL_USER, pass: process.env.GMAIL_APP_PASSWORD }, logger: false,
  })
  const self = (process.env.GMAIL_USER || '').toLowerCase()
  const out = []
  try {
    await client.connect()
    const lock = await client.getMailboxLock(await allMailPath(client))
    try {
      const since = new Date(Date.now() - days * 86400000)
      const matches = []
      for await (const msg of client.fetch({ since }, { uid: true, envelope: true })) {
        const addr = (msg.envelope?.from?.[0]?.address || '').toLowerCase()
        if (!addr || addr === self) continue
        if (customerEmails.has(addr)) {
          matches.push({ uid: msg.uid, from: addr, subject: msg.envelope?.subject || '', date: msg.envelope?.date || new Date() })
        }
      }
      for (const m of matches) {
        let text = ''
        try {
          for await (const msg of client.fetch({ uid: m.uid }, { uid: true, source: true })) {
            const parsed = await simpleParser(msg.source)
            text = stripQuoted(parsed.text || parsed.subject || '')
          }
        } catch { /* skip body on parse error */ }
        out.push({ from: m.from, subject: m.subject, date: m.date, text })
      }
    } finally { lock.release() }
  } catch {
    // best effort — Gmail unreachable should never break the Brain
  } finally {
    await client.logout().catch(() => {})
  }
  return out
}
