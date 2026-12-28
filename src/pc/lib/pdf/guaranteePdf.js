import { jsPDF } from 'jspdf'
import autoTable from 'jspdf-autotable'
import { C, M, PW, PH, CW, fmtDate, formatGBP } from './pdfCommon.js'
import { HUBB_LOGO, HUBB_LOGO_ASPECT } from './logo.js'
import { GUARANTEE_EXCLUSIONS } from '../surveyOptions.js'
import { dampWorkTypeLabel } from '../guarantee.js'

const exclusionLabel = (k) => GUARANTEE_EXCLUSIONS.find((e) => e.key === k)?.label || k

function ensure(doc, y, need) {
  if (y + need > PH - 24) { doc.addPage(); return 26 }
  return y
}
function para(doc, text, x, y, w, lh = 4.8) {
  const lines = doc.splitTextToSize(text, w)
  for (const line of lines) {
    y = ensure(doc, y, lh)
    doc.text(line, x, y)
    y += lh
  }
  return y
}
// Thin yellow border on every page — drawn last so it covers all pages.
function drawBorders(doc) {
  const pages = doc.getNumberOfPages()
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i)
    doc.setDrawColor(...C.yellow).setLineWidth(0.8)
    doc.rect(8, 8, PW - 16, PH - 16)
  }
}

// Certificate of Guarantee — built entirely from the immutable snapshot on the
// guarantee row. extras carries the job/quote reference numbers + issuer name.
export function generateGuaranteePdf(g, { jobNumber = '', quoteNumber = '', issuedByName = '' } = {}) {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' })
  const items = g.guaranteed_items || []
  const maxPeriod = items.reduce((m, it) => Math.max(m, Number(it.period_years) || 0), 0)
  const periodLabel = maxPeriod ? `${maxPeriod} year${maxPeriod === 1 ? '' : 's'}` : '—'

  // ═══ PAGE 1 — COVER ═══════════════════════════════════════════════
  const logoH = 18
  const logoW = logoH * HUBB_LOGO_ASPECT
  doc.addImage(HUBB_LOGO, 'PNG', (PW - logoW) / 2, 24, logoW, logoH)

  doc.setFont('times', 'bold').setFontSize(40).setTextColor(...C.black)
  doc.text('Certificate', PW / 2, 66, { align: 'center' })
  doc.setFont('times', 'italic').setFontSize(20)
  doc.text('of Guarantee', PW / 2, 78, { align: 'center' })

  doc.setFont('helvetica', 'bold').setFontSize(11).setTextColor(...C.black)
  doc.text('D A M P   P R O O F I N G   W O R K S', PW / 2, 90, { align: 'center' })
  doc.setDrawColor(...C.yellow).setLineWidth(0.8)
  doc.line(PW / 2 - 40, 94, PW / 2 + 40, 94)

  // Property + customer (typeset values, no fill-in lines)
  doc.setFont('helvetica', 'normal').setFontSize(9).setTextColor(...C.grey)
  doc.text('This is to certify that the works carried out at', PW / 2, 108, { align: 'center' })
  doc.setFont('helvetica', 'bold').setFontSize(13).setTextColor(...C.black)
  para(doc, g.property_address || '—', M, 116, CW, 6) // centered below
  // (centre the address manually)
  doc.setFont('helvetica', 'normal').setFontSize(10).setTextColor(...C.grey)
  doc.text('for', PW / 2, 132, { align: 'center' })
  doc.setFont('helvetica', 'bold').setFontSize(13).setTextColor(...C.black)
  doc.text(g.customer_name || '—', PW / 2, 139, { align: 'center' })

  // Three-column strip
  const stripY = 150
  doc.setDrawColor(...C.line).setLineWidth(0.2)
  doc.line(M, stripY, PW - M, stripY)
  const col = [
    ['Certificate No.', g.certificate_number || '—'],
    ['Guarantee Period', periodLabel],
    ['Expiry Date', fmtDate(g.expiry_date)],
  ]
  col.forEach(([label, val], i) => {
    const cx = M + CW * (i + 0.5) / 3
    doc.setFont('helvetica', 'normal').setFontSize(8).setTextColor(...C.grey)
    doc.text(label, cx, stripY + 6, { align: 'center' })
    doc.setFont('helvetica', 'bold').setFontSize(11).setTextColor(...C.black)
    doc.text(String(val), cx, stripY + 12, { align: 'center' })
  })
  doc.line(M, stripY + 16, PW - M, stripY + 16)

  // Certifying paragraph
  doc.setFont('helvetica', 'normal').setFontSize(9.5).setTextColor(...C.black)
  const cert = `${g.legal_entity_name} (Company No. ${g.company_number}) certifies that the damp proofing works detailed overleaf have been carried out to the above property and are guaranteed against the recurrence of rising and/or penetrating dampness for the period stated, subject to the details and conditions overleaf. This guarantee commences on ${fmtDate(g.commencement_date)}.`
  let y = para(doc, cert, M, stripY + 26, CW, 5)

  doc.setFont('helvetica', 'italic').setFontSize(8.5).setTextColor(...C.grey)
  para(doc, `Issued subject to, and having effect only together with, the details and conditions overleaf and the accompanying Damp Proofing Works Guarantee ${g.terms_version}.`, M, y + 3, CW, 4.4)

  // Issuance footer — digitally issued certificate, no signature required.
  const sigY = PH - 34
  doc.setFont('helvetica', 'normal').setFontSize(8).setTextColor(...C.grey)
  para(doc, `This certificate is issued digitally by ${g.legal_entity_name} (Company No. ${g.company_number}) and is a valid record of your guarantee without a signature.`, M, sigY, CW, 4.2)
  doc.setFont('helvetica', 'bold').setFontSize(8.5).setTextColor(...C.black)
  doc.text(`Date of issue: ${fmtDate(g.issued_at)}     ·     Certificate No. ${g.certificate_number}`, M, sigY + 9)

  // ═══ PAGE 2 — DETAILS & CONDITIONS ════════════════════════════════
  doc.addPage()
  doc.addImage(HUBB_LOGO, 'PNG', M, 14, 14 * HUBB_LOGO_ASPECT, 14)
  doc.setFont('helvetica', 'bold').setFontSize(13).setTextColor(...C.black)
  doc.text('CERTIFICATE OF GUARANTEE', PW - M, 22, { align: 'right' })
  doc.setDrawColor(...C.yellow).setLineWidth(0.7)
  doc.line(M, 34, PW - M, 34)
  y = 42

  const sec = (t) => {
    y = ensure(doc, y, 11)
    doc.setFont('helvetica', 'bold').setFontSize(10).setTextColor(...C.black)
    doc.text(t, M, y)
    y += 4
  }

  // 1. Reference
  autoTable(doc, {
    startY: y, margin: { left: M, right: M }, theme: 'plain',
    body: [
      ['Certificate No.', g.certificate_number, 'Date of issue', fmtDate(g.issued_at)],
      ['Customer', g.customer_name, 'Property', g.property_address],
      ['Survey report ref', jobNumber || '—', 'Quotation ref', quoteNumber || '—'],
      ['Issued by', `${g.legal_entity_name} (Co. No. ${g.company_number})`, '', ''],
    ],
    styles: { fontSize: 8, cellPadding: 1.1, textColor: [20, 20, 20] },
    columnStyles: { 0: { fontStyle: 'bold', cellWidth: 30 }, 1: { cellWidth: 55 }, 2: { fontStyle: 'bold', cellWidth: 30 }, 3: { cellWidth: 55 } },
  })
  y = doc.lastAutoTable.finalY + 4

  // 2. What is guaranteed
  sec('1. What is guaranteed')
  autoTable(doc, {
    startY: y, margin: { left: M, right: M },
    head: [['Element', 'Guaranteed against', 'Period', 'Expiry']],
    body: items.map((it) => [
      it.description || '',
      dampWorkTypeLabel(it.damp_work_type),
      `${it.period_years} yr${it.period_years === 1 ? '' : 's'}`,
      fmtDate(it.expiry_date),
    ]),
    styles: { fontSize: 8, cellPadding: 1.5, lineColor: C.line, lineWidth: 0.1 },
    headStyles: { fillColor: C.black, textColor: C.white, fontStyle: 'bold' },
    alternateRowStyles: { fillColor: C.lightRow },
    columnStyles: { 0: { cellWidth: 62 }, 1: { cellWidth: 52 }, 2: { cellWidth: 22, halign: 'center' }, 3: { cellWidth: 34 } },
  })
  y = doc.lastAutoTable.finalY + 3
  doc.setFont('helvetica', 'normal').setFontSize(8.5).setTextColor(...C.black)
  y = ensure(doc, y, 6)
  doc.text(`Guarantee commences: ${fmtDate(g.commencement_date)}`, M, y); y += 4
  doc.text(`Guaranteed value (ex VAT): ${formatGBP(g.guaranteed_value_ex_vat)}`, M, y); y += 4

  // 3. What is not guaranteed
  sec('2. What is not guaranteed')
  if ((g.excluded_items || []).length) {
    autoTable(doc, {
      startY: y, margin: { left: M, right: M },
      head: [['Works not covered by this guarantee']],
      body: g.excluded_items.map((it) => [`${it.description}${it.specification ? ' — ' + it.specification : ''}`]),
      styles: { fontSize: 8, cellPadding: 1.5, lineColor: C.line, lineWidth: 0.1 },
      headStyles: { fillColor: [90, 90, 90], textColor: C.white, fontStyle: 'bold' },
      columnStyles: { 0: { cellWidth: CW } },
    })
    y = doc.lastAutoTable.finalY + 3
  }
  doc.setFont('helvetica', 'normal').setFontSize(8.5).setTextColor(...C.black)
  y = para(doc, 'Any works listed above, and all non damp-proofing works (including repointing, brickwork, rainwater goods and making good), are not covered by this guarantee. They carry our standard 12 month workmanship warranty from the date of practical completion.', M, y, CW, 4.1) + 3

  // 4. Site conditions excluded
  sec('3. Site conditions excluded at this property')
  const ticked = (g.exclusions || []).map(exclusionLabel)
  if (g.exclusions_other) ticked.push(g.exclusions_other)
  doc.setFont('helvetica', 'normal').setFontSize(8.5).setTextColor(...C.black)
  if (ticked.length) {
    for (const t of ticked) {
      y = para(doc, `•  ${t}`, M, y, CW, 4.1) + 0.5
    }
  } else {
    y = para(doc, 'None identified.', M, y, CW) + 1
  }
  y += 2

  // 5. Status, terms, transfer
  sec('4. Status, terms and transfer')
  doc.setFont('helvetica', 'normal').setFontSize(8.5).setTextColor(...C.black)
  y = para(doc, `This is a company-backed guarantee provided by ${g.legal_entity_name} (Company No. ${g.company_number}).`, M, y, CW, 4.1) + 2
  if (g.ibg_provider) {
    y = para(doc, `An insurance-backed guarantee is also provided by ${g.ibg_provider}${g.ibg_policy_number ? ', policy no. ' + g.ibg_policy_number : ''}${g.ibg_term_years ? ', for a term of ' + g.ibg_term_years + ' years' : ''}, which protects this guarantee in the event that the company ceases to trade.`, M, y, CW, 4.1) + 2
  }
  y = para(doc, `This certificate has effect only together with the Damp Proofing Works Guarantee ${g.terms_version}, which is incorporated by reference and sets out the full terms and conditions.`, M, y, CW, 4.1) + 2
  y = para(doc, 'This guarantee is transferable to a subsequent owner of the property on one occasion, subject to written notification. Your statutory rights are not affected.', M, y, CW, 4.1) + 3

  drawBorders(doc)
  return doc
}
