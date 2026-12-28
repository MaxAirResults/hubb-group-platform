import { newDoc, drawHeader, finalizeFooter, ensure, label, para, gbp, longDate, C, M, PW, CW, hex } from './common.js'
import autoTable from 'jspdf-autotable'

// One engineer's pay statement for a month: the jobs the customer paid for
// and their share of each.
export function generatePayStatementPdf({ division, person, month, items, rules, runDate }) {
  const doc = newDoc()
  const monthLabel = new Date(`${month}T00:00:00`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })
  let y = drawHeader(doc, division, { title: 'Pay statement', subtitle: `${person.full_name}  ·  ${monthLabel}  ·  paid ${longDate(runDate)}` })
  const sum = (k) => items.reduce((t, p) => t + Number(p[k] || 0), 0)

  autoTable(doc, {
    startY: y, margin: { left: M, right: M }, theme: 'plain',
    styles: { font: 'helvetica', fontSize: 8.5, cellPadding: 2, textColor: [40, 40, 40] },
    headStyles: { fontStyle: 'bold', textColor: [110, 110, 110], fontSize: 7, lineWidth: { bottom: 0.5 }, lineColor: [0, 0, 0] },
    columnStyles: { 2: { halign: 'right' }, 3: { halign: 'right' }, 4: { halign: 'right' }, 5: { halign: 'right' }, 6: { halign: 'right', fontStyle: 'bold' } },
    head: [['CUSTOMER PAID', 'JOB', 'HOURS', `LABOUR ${rules.labour_share_pct ?? ''}%`, `GAS ${rules.gas_share_pct ?? ''}%`, 'MATERIALS', 'TOTAL']],
    body: items.map((p) => [longDate(p.earned), p.job_number ? `${p.job_number}${p.multi && p.day_no ? ` day ${p.day_no}` : ''} · ${p.customer_name}` : `${p.note || 'Day'} (not a job)`, String(p.hours), gbp(p.labour), p.gas ? gbp(p.gas) : '-', p.materials ? gbp(p.materials) : '-', gbp(p.total)]),
    foot: [['', 'Total', String(sum('hours')), gbp(sum('labour')), gbp(sum('gas')), gbp(sum('materials')), gbp(sum('total'))]],
    footStyles: { fontStyle: 'bold', textColor: [0, 0, 0], fontSize: 9.5, lineWidth: { top: 0.5 }, lineColor: [0, 0, 0] },
    didDrawPage: () => {},
  })
  y = doc.lastAutoTable.finalY + 10
  y = para(doc, `Pay is your share of each invoice the customer has paid: ${rules.labour_share_pct}% of on-site hours, ${rules.gas_share_pct}% of tracer gas, materials reimbursed at cost${rules.materials_cap != null ? ` up to ${gbp(rules.materials_cap)}` : ''}. Jobs the customer hasn't paid for yet are not included and roll into a later month. Paid on the 16th of the month following.`, y, { size: 8, color: C.grey })
  if (!items.length) y = para(doc, `Nothing paid by customers in ${monthLabel}.`, y)
  finalizeFooter(doc, division)
  return doc
}
