import { jsPDF } from 'jspdf'
import autoTable from 'jspdf-autotable'
import { C, M, PW, CW, fmtDate, formatGBP, drawHeader, sectionHeading, finalizeFooter } from './pdfCommon.js'
import { GROUPS, lineTotalPence, totalsPence, fromPence, unitShort, unitPlural } from '../pricelist.js'

// Customer-facing quotation from the on-site generator. Two sections (fixes
// the cause / making good), totals with the deposit, what's included and
// what isn't, guarantees, terms. data = { job, quote, lines, surveyorName }
export function generateQuoteV2Pdf({ job, quote, lines: rawLines, surveyorName, settings, items = [] }) {
  const byId = Object.fromEntries(items.map((i) => [i.id, i]))
  const lines = rawLines.map((l) => ({ ...l, included: l.included ?? byId[l.price_item_id]?.included, not_included: l.not_included ?? byId[l.price_item_id]?.not_included, guarantee: l.guarantee ?? byId[l.price_item_id]?.guarantee }))
  const doc = new jsPDF({ unit: 'mm', format: 'a4' })
  const issued = quote.created_at ? new Date(quote.created_at) : new Date()
  const validUntil = quote.valid_until || new Date(Date.now() + (quote.valid_days || 30) * 86400000).toISOString().slice(0, 10)
  const t = totalsPence(lines, quote.deposit_pct ?? settings?.deposit_pct ?? 20, Math.round((Number(quote.discount_ex_vat) || 0) * 100))

  let y = drawHeader(doc, { title: 'QUOTATION', details: [quote.quote_number, `Date: ${fmtDate(issued)}`, `Valid until: ${fmtDate(validUntil)}`] })

  doc.setFont('helvetica', 'normal').setFontSize(9).setTextColor(...C.grey)
  doc.text('Prepared for:', M, y)
  doc.setFont('helvetica', 'bold').setFontSize(12).setTextColor(...C.black)
  doc.text(job.customer_name || '-', M, y + 6)
  doc.setFont('helvetica', 'normal').setFontSize(10)
  doc.text(job.property_address || '-', M, y + 12)
  doc.text(job.property_postcode || '', M, y + 17)
  doc.text(`Survey date: ${fmtDate(job.survey_date)}`, PW - M, y + 6, { align: 'right' })
  doc.text(`Surveyor: ${surveyorName || '-'}`, PW - M, y + 12, { align: 'right' })
  y += 28

  if (job.notes && quote.engine === 'v2' && job.survey_type === 'free') {
    y = sectionHeading(doc, 'What we found', y)
    doc.setFont('helvetica', 'normal').setFontSize(10).setTextColor(...C.black)
    const w = doc.splitTextToSize(job.notes, CW); doc.text(w, M, y); y += w.length * 4.8 + 4
  }

  for (const g of GROUPS) {
    const rows = lines.filter((l) => (l.group_key || 'cause') === g.key)
    if (!rows.length) continue
    if (y > 230) { doc.addPage(); y = 20 }
    y = sectionHeading(doc, g.label, y)
    autoTable(doc, {
      startY: y, margin: { left: M, right: M },
      head: [['Work', 'Qty', 'Unit', 'Price', 'Total']],
      body: rows.map((l) => [
        { content: [l.description, l.specification, l.location ? `Location: ${l.location}` : null, l.note].filter(Boolean).join('\n'), styles: { fontStyle: 'normal' } },
        l.unit === 'fixed' ? '1' : String(Number(l.quantity) || 1).replace(/\.0+$/, ''),
        l.unit === 'fixed' ? 'fixed' : unitShort(l.unit),
        l.office_to_price ? 'TBC' : l.covers_qty != null ? `${formatGBP(l.unit_price)} to ${Number(l.covers_qty)} ${unitPlural(l.unit)}${Math.max(0, (Number(l.quantity) || 0) - Number(l.covers_qty)) ? ` + ${formatGBP(l.extra_price)}/${unitShort(l.unit)}` : ''}` : formatGBP(l.unit_price),
        l.office_to_price ? 'TBC' : formatGBP(fromPence(lineTotalPence(l))),
      ]),
      didParseCell: (d) => { if (d.section === 'body' && d.column.index === 0) { const [first, ...rest] = String(d.cell.raw.content || '').split('\n'); d.cell.text = [first, ...rest]; } },
      styles: { fontSize: 9, cellPadding: 2.2, textColor: [20, 20, 20], lineColor: C.line, lineWidth: 0.1, valign: 'top' },
      headStyles: { fillColor: C.black, textColor: C.white, fontStyle: 'bold' },
      alternateRowStyles: { fillColor: C.lightRow },
      columnStyles: { 0: { cellWidth: 96 }, 1: { cellWidth: 14, halign: 'right' }, 2: { cellWidth: 14, halign: 'center' }, 3: { cellWidth: 23, halign: 'right' }, 4: { cellWidth: 23, halign: 'right' } },
      willDrawCell: (d) => { if (d.section === 'body' && d.column.index === 0 && d.row.index >= 0) { /* bold first line */ } },
    })
    y = doc.lastAutoTable.finalY + 8
  }

  // Totals
  if (y > 225) { doc.addPage(); y = 20 }
  const boxX = PW - M - 78
  const row = (label, val, bold = false) => {
    doc.setFont('helvetica', bold ? 'bold' : 'normal').setFontSize(10).setTextColor(...C.black)
    doc.text(label, boxX, y); doc.text(val, PW - M, y, { align: 'right' }); y += 6
  }
  if (t.discount) { row('Works total (ex VAT):', formatGBP(fromPence(t.gross))); row('Discount:', '-' + formatGBP(fromPence(t.discount))) }
  row('Subtotal (ex VAT):', formatGBP(fromPence(t.subtotal)))
  row('VAT:', formatGBP(fromPence(t.vat)))
  y += 1
  doc.setFillColor(...C.yellow); doc.rect(boxX - 3, y - 4.5, 81, 11, 'F')
  doc.setFont('helvetica', 'bold').setFontSize(13).setTextColor(...C.black)
  doc.text('TOTAL inc VAT', boxX, y + 3); doc.text(formatGBP(fromPence(t.total)), PW - M, y + 3, { align: 'right' })
  y += 14
  row(`Deposit to book (${Number(quote.deposit_pct ?? settings?.deposit_pct ?? 20)}%):`, formatGBP(fromPence(t.deposit)))
  row('Balance on completion:', formatGBP(fromPence(t.balance)))
  y += 4

  // Included / not included / guarantee, collected from the items, deduplicated
  const uniq = (k) => [...new Set(lines.map((l) => l[k]).filter(Boolean))]
  const block = (title, items) => {
    if (!items.length) return
    if (y > 250) { doc.addPage(); y = 20 }
    doc.setFont('helvetica', 'bold').setFontSize(10).setTextColor(...C.black); doc.text(title, M, y); y += 5
    doc.setFont('helvetica', 'normal').setFontSize(9).setTextColor(...C.black)
    for (const it of items) { const w = doc.splitTextToSize('• ' + it, CW); doc.text(w, M, y); y += w.length * 4.2 + 1 }
    y += 3
  }
  block("What's included", uniq('included'))
  block('Not included', uniq('not_included'))
  block('Guarantee', uniq('guarantee'))

  if (y > 255) { doc.addPage(); y = 20 }
  doc.setFont('helvetica', 'normal').setFontSize(8).setTextColor(...C.grey)
  const terms = [
    `This quotation is valid for ${quote.valid_days || 30} days from the date of issue. Prices are shown ex VAT with VAT added at the rate stated.`,
    `A deposit of ${Number(quote.deposit_pct ?? settings?.deposit_pct ?? 20)}% secures your booking; the balance is due on completion.`,
    'Unseen or concealed defects not visible or accessible at the time of survey are excluded; any such works found once areas are opened up will be quoted separately.',
    'Work is subject to HUBB Group Property Care Ltd standard terms.',
  ]
  terms.forEach((s) => { const tl = doc.splitTextToSize('• ' + s, CW); doc.text(tl, M, y); y += tl.length * 3.6 + 1.5 })

  finalizeFooter(doc)
  return doc
}
