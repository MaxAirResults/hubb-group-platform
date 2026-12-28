import { newDoc, drawHeader, finalizeFooter, para, longDate, C, M } from './common.js'
import autoTable from 'jspdf-autotable'

// One person's timesheet for a month: every day on site (clock times, rate 1
// and rate 2 hours) and every non-job day. What the engineer checks.
export function generateTimesheetPdf({ division, person, month, rows, totals, sheet }) {
  const doc = newDoc()
  const monthLabel = new Date(`${month}T00:00:00`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })
  const status = { published: 'to check', sent: 'sent to check', confirmed: 'confirmed', queried: 'queried' }[sheet?.status] || 'draft'
  let y = drawHeader(doc, division, { title: 'Timesheet', subtitle: `${person.full_name}  ·  ${monthLabel}  ·  ${status}` })
  const h = (n) => (Number(n) ? String(Math.round(Number(n) * 100) / 100) : '-')
  const day = (iso) => new Date(`${iso}T00:00:00`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })
  autoTable(doc, {
    startY: y, margin: { left: M, right: M }, theme: 'plain',
    styles: { font: 'helvetica', fontSize: 8.5, cellPadding: 2, textColor: [40, 40, 40] },
    headStyles: { fontStyle: 'bold', textColor: [110, 110, 110], fontSize: 7, lineWidth: { bottom: 0.5 }, lineColor: [0, 0, 0] },
    columnStyles: { 2: { halign: 'center' }, 3: { halign: 'center' }, 4: { halign: 'right' }, 5: { halign: 'right' }, 6: { halign: 'right', fontStyle: 'bold' } },
    head: [['DATE', 'JOB', 'START', 'FINISH', 'RATE 1 HRS', 'RATE 2 HRS', 'HOURS', 'NOTE']],
    body: rows.map((r) => [day(r.date), r.kind === 'job' ? `${r.job_number || ''}${r.day_no ? ` day ${r.day_no}` : ''} · ${r.customer_name || ''}${r.postcode ? `, ${r.postcode}` : ''}${r.role === 'second' ? ' (second engineer)' : ''}` : `${r.note} (not a job)`,
      r.start || '-', r.end || '-', h(r.r1), h(r.r2), h(r.hours), r.kind === 'job' ? (r.note || '') : '']),
    foot: [['', `${totals.days} ${totals.days === 1 ? 'day' : 'days'}`, '', '', h(totals.r1), h(totals.r2), h(totals.hours), '']],
    footStyles: { fontStyle: 'bold', textColor: [0, 0, 0], fontSize: 9.5, lineWidth: { top: 0.5 }, lineColor: [0, 0, 0] },
  })
  y = doc.lastAutoTable.finalY + 10
  if (!rows.length) y = para(doc, `Nothing recorded in ${monthLabel}.`, y)
  y = para(doc, 'Rate 1 is standard hours, rate 2 out of hours, as recorded on the job sheets. Pay is worked out from these hours once each customer has paid - see your pay statement. If anything here is wrong, say so in the app before pay day and the office will put it right.', y, { size: 8, color: C.grey })
  if (sheet?.engineer_note) para(doc, `${person.full_name.split(' ')[0]} said: "${sheet.engineer_note}"`, y, { size: 8.5 })
  finalizeFooter(doc, division)
  return doc
}
