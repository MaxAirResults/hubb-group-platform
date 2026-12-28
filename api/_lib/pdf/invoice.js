import { newDoc, drawHeader, finalizeFooter, para, label, box, gbp, longDate, C, M, PW, CW, hex } from './common.js'
import autoTable from 'jspdf-autotable'

// The customer's invoice: what was done, the lines, the totals, how to pay.
export function generateInvoicePdf({ division, job, invoice, visits = [], payUrl }) {
  const doc = newDoc()
  const paid = invoice.status === 'paid'
  const days = visits.filter((v) => !invoice.visit_id || v.id === invoice.visit_id)
  const when = days.length ? days.map((v) => longDate(v.date)).join(', ') : longDate(invoice.raised_at)
  let y = drawHeader(doc, division, { title: paid ? `Invoice ${invoice.number} - PAID` : `Invoice ${invoice.number}`,
    subtitle: `${job.customer_name}  ·  ${job.address}, ${job.postcode}`,
    details: [`Issued ${longDate(invoice.raised_at)}  ·  Job ${job.job_number}  ·  Work on site ${when}`, paid ? `Paid ${longDate(invoice.paid_at)}${invoice.paid_via ? ` (${String(invoice.paid_via).replace('_', ' ')})` : ''}` : `Payment due on receipt`] })

  if (invoice.notes) {
    label(doc, 'WORK CARRIED OUT', M, y); y += 4
    y = para(doc, invoice.notes, y)
    y += 2
  }
  const vatRate = Number(division.vat_rate ?? 20)
  const lines = (invoice.lines || []).map((l) => ({ ...l, amount: (Number(l.qty) || 0) * (Number(l.unit_price) || 0) }))
  const subtotal = lines.reduce((t, l) => t + l.amount, 0)
  const vat = Math.round(subtotal * vatRate) / 100
  autoTable(doc, {
    startY: y, margin: { left: M, right: M }, theme: 'plain',
    styles: { font: 'helvetica', fontSize: 9, cellPadding: 2.2, textColor: [40, 40, 40] },
    headStyles: { fontStyle: 'bold', textColor: [110, 110, 110], fontSize: 7, lineWidth: { bottom: 0.5 }, lineColor: [0, 0, 0] },
    columnStyles: { 0: { cellWidth: CW - 70 }, 1: { halign: 'right', cellWidth: 22 }, 2: { halign: 'right', cellWidth: 24 }, 3: { halign: 'right', cellWidth: 24, fontStyle: 'bold' } },
    head: [['DESCRIPTION', 'QTY', 'UNIT PRICE', 'AMOUNT']],
    body: lines.map((l) => [`${l.description}${l.tbc ? ` (${l.tbc})` : ''}`, `${l.qty} ${l.unit === 'hr' ? 'hr' : l.unit === 'bottle' ? (l.qty === 1 ? 'bottle' : 'bottles') : ''}`.trim(), gbp(l.unit_price), gbp(l.amount)]),
    foot: [['', '', 'Subtotal', gbp(subtotal)], ['', '', `VAT ${vatRate}%`, gbp(vat)], ['', '', 'Total', gbp(subtotal + vat)]],
    footStyles: { textColor: [0, 0, 0], fontSize: 9.5, halign: 'right' },
    didParseCell: (d) => { if (d.section === 'foot' && d.row.index === 2) { d.cell.styles.fontStyle = 'bold'; d.cell.styles.fontSize = 11; d.cell.styles.lineWidth = { top: 0.5 }; d.cell.styles.lineColor = [0, 0, 0] } },
  })
  y = doc.lastAutoTable.finalY + 10

  const co = division.company || {}
  y = box(doc, division, y, (_d, yy) => {
    label(doc, paid ? 'THANK YOU' : 'HOW TO PAY', M + 4, yy); yy += 5
    if (paid) return para(doc, 'This invoice has been paid. Your report is on its way if it is not with you already.', yy, { x: M + 4, width: CW - 8 })
    if (co.bank) yy = para(doc, `Bank transfer: ${co.bank}  ·  reference ${invoice.number}`, yy, { x: M + 4, width: CW - 8, bold: true })
    yy = para(doc, 'Or pay our engineer on the card machine while they are with you.', yy, { x: M + 4, width: CW - 8 })
    if (payUrl) yy = para(doc, `View this invoice online: ${payUrl}`, yy, { x: M + 4, width: CW - 8, size: 8.5, color: C.grey })
    if (co.payment_terms) yy = para(doc, co.payment_terms, yy, { x: M + 4, width: CW - 8, size: 8.5, color: C.grey })
    return yy
  })
  finalizeFooter(doc, division)
  return doc
}
