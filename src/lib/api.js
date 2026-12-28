import { supabase, isSupabaseConfigured } from './supabase'

// Open a server-built PDF in a new tab (report, pay statement). The session
// token goes in the URL because a new tab can't carry a header; the function
// accepts either. In demo mode there's no server, so the HTML page is shown.
export async function openPdf(path, fallback) {
  if (!isSupabaseConfigured) { if (fallback) window.open(fallback, '_blank'); return }
  const { data: { session } } = await supabase.auth.getSession()
  const url = `${path}${path.includes('?') ? '&' : '?'}token=${encodeURIComponent(session?.access_token || '')}`
  window.open(url, '_blank', 'noopener')
}
// Call one of our serverless endpoints as the signed-in user.
export async function apiCall(path, { method = 'POST', body } = {}) {
  const { data: { session } } = await supabase.auth.getSession()
  const r = await fetch(path, { method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token || ''}` }, body: body ? JSON.stringify(body) : undefined })
  const out = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(out.error || `Request failed (${r.status})`)
  return out
}
export const reportPdfUrl = (jobId) => `/api/report-pdf?job=${jobId}`
export const payStatementPdfUrl = (division, profile, month) => `/api/pay-statement-pdf?division=${division}&profile=${profile}&month=${month}`
export const timesheetPdfUrl = (division, profile, month) => `/api/timesheet-pdf?division=${division}&profile=${profile}&month=${month}`
