// The standard remedial-works booking confirmation (Max's template). Shared by
// the server agent / WhatsApp command channel (api/_lib/commands.js) and the
// office email composer (EmailComposer.jsx) so the wording can never drift
// between the two. Pure — no server-only imports — so the client can use it.
//
// Figures are always computed from the accepted quote so they can never be
// wrong; the logistics (start time, access, parking, on-site contact) are
// filled per job. No em dashes.

const gbp = (n) =>
  `£${(Number(n) || 0).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

export function ordinalDate(d) {
  const dt = new Date(d)
  const n = dt.getDate()
  const suffix =
    n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th'
  return `${n}${suffix} ${dt.toLocaleDateString('en-GB', { month: 'long' })}`
}

export function buildWorksBooking({ job, quote, link, opts = {} }) {
  const first = (job.customer_name || '').split(' ')[0] || 'there'
  let property = (job.property_address || '').trim()
  const pc = (job.property_postcode || '').trim()
  if (pc && !property.replace(/\s/g, '').toLowerCase().includes(pc.replace(/\s/g, '').toLowerCase()))
    property = [property, pc].filter(Boolean).join(', ')
  property = property || '[property address]'
  const worksExVat = Number(quote.subtotal) || 0
  const worksIncVat = Number(quote.total_inc_vat) || Math.round(worksExVat * 1.2 * 100) / 100
  const depositExVat = Math.round(worksExVat * 0.2 * 100) / 100
  const balanceExVat = Math.round((worksExVat - depositExVat) * 100) / 100
  const start = opts.startDate ? ordinalDate(opts.startDate) : '[start date]'
  const startTime = opts.startTime || '[start time to confirm]'
  const durRaw = opts.durationDays || job.works_days
  const durationLine = durRaw
    ? /^\d+$/.test(String(durRaw))
      ? `${durRaw} working days`
      : String(durRaw)
    : 'to be confirmed on site'
  const access =
    opts.access || 'please confirm how we will access the site on the day (someone on site, keys, or a key safe code)'
  const parking = opts.parking || 'one vehicle'
  const contact = opts.contact || 'Lewis'
  const certLine =
    opts.certLine === false
      ? ''
      : ' Any gas, electrical or plumbing disconnection will be carried out by a qualified engineer and certificated.'
  return `Hi ${first},

Thank you for instructing us. I'm pleased to confirm your works are booked in. Everything you need is set out below, please have a read through and let me know if anything looks wrong.

JOB SUMMARY
Property: ${property}
Quote reference: ${quote.quote_number}
Works total: ${gbp(worksExVat)} + VAT (${gbp(worksIncVat)} including VAT)
Deposit (20%): ${gbp(depositExVat)} + VAT
Balance: ${gbp(balanceExVat)} + VAT, due on completion

DATES
Start date: ${start}, from approximately ${startTime}
Expected duration: ${durationLine}

BEFORE WE START - WHAT WE NEED FROM YOU
- Access arranged: ${access}
- Working areas cleared of belongings and floor coverings where possible. We'll move anything heavy.
- Parking for ${parking} if possible
- Access to a mains socket and water supply
- Pets kept clear of the working areas

WHAT TO EXPECT ON SITE
Our team will protect floors and adjacent areas before starting and clean down at the end of each day. There will be some dust and noise while work is underway.${certLine}

NEXT STEPS
1. Pay the deposit using the link below. This secures your dates.
2. Once your deposit is received, we'll send over our insurance documents and operative IDs.
3. We'll contact you two working days before the start date to confirm arrival time and access.
4. Works commence ${start}. ${contact} will be your point of contact on site.
5. If any concealed defect is found once areas are opened up, we'll report it to you and quote separately before any additional work is carried out. Nothing extra happens without your approval.
6. On completion you'll receive your final invoice, photographs of the completed works and your guarantee documents.

DEPOSIT LINK
${link}

GUARANTEE
The damp proofing elements of these works carry a 10 or 20 year guarantee. Non-damp works carry a 12 month workmanship warranty. Full terms and your certificate will be issued on completion.

If you need to move the dates or have any questions in the meantime, just reply to this email or give us a call.

Best regards,`
}
