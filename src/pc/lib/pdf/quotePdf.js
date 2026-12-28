import { jsPDF } from 'jspdf'
import autoTable from 'jspdf-autotable'
import {
  C,
  M,
  PW,
  CW,
  fmtDate,
  formatGBP,
  drawHeader,
  sectionHeading,
  finalizeFooter,
} from './pdfCommon.js'
import { DAMP_TYPES, SEVERITIES } from '../surveyOptions.js'
import { lineTotal } from '../money.js'

const label = (opts, v) => opts.find((o) => o.value === v)?.label || v || '—'

// Customer-facing quotation. data = { job, survey, quote, lines, surveyorName }
export function generateQuotePdf({ job, survey, quote, lines, surveyorName }) {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' })
  const issued = quote.created_at ? new Date(quote.created_at) : new Date()

  let y = drawHeader(doc, {
    title: 'SURVEY QUOTATION',
    details: [
      quote.quote_number,
      `Date issued: ${fmtDate(issued)}`,
      `Valid until: ${fmtDate(quote.valid_until)}`,
    ],
  })

  // ── Prepared for ────────────────────────────────────────────────
  doc.setFont('helvetica', 'normal').setFontSize(9).setTextColor(...C.grey)
  doc.text('Prepared for:', M, y)
  doc.setFont('helvetica', 'bold').setFontSize(12).setTextColor(...C.black)
  doc.text(job.customer_name || '—', M, y + 6)
  doc.setFont('helvetica', 'normal').setFontSize(10)
  doc.text(job.property_address || '—', M, y + 12)
  doc.text(job.property_postcode || '', M, y + 17)

  doc.setFontSize(10).setTextColor(...C.black)
  doc.text(`Survey date: ${fmtDate(job.survey_date)}`, PW - M, y + 6, { align: 'right' })
  doc.text(`Surveyor: ${surveyorName || '—'}`, PW - M, y + 12, { align: 'right' })
  y += 28

  // ── Survey findings ─────────────────────────────────────────────
  y = sectionHeading(doc, 'Survey Findings', y)
  doc.setFont('helvetica', 'normal').setFontSize(10).setTextColor(...C.black)
  const damps =
    (survey.damp_type || []).map((d) => label(DAMP_TYPES, d)).join(', ') || '—'
  doc.text(`Damp type(s) identified: ${damps}`, M, y)
  y += 5.5
  doc.text(`Severity: ${label(SEVERITIES, survey.severity)}`, M, y)
  y += 6
  if (survey.summary_findings) {
    const wrapped = doc.splitTextToSize(survey.summary_findings, CW)
    doc.text(wrapped, M, y)
    y += wrapped.length * 4.8 + 2
  }
  y += 2

  // ── Recommended works ───────────────────────────────────────────
  y = sectionHeading(doc, 'Recommended Works', y)
  autoTable(doc, {
    startY: y,
    margin: { left: M, right: M },
    head: [['Description', 'Specification', 'Qty', 'Unit', 'Unit Price', 'Total']],
    body: (lines || []).map((l) => [
      l.description || '',
      l.specification || '',
      String(l.quantity ?? ''),
      l.unit || '',
      formatGBP(l.unit_price),
      formatGBP(lineTotal(l)),
    ]),
    styles: {
      fontSize: 9,
      cellPadding: 2.2,
      textColor: [20, 20, 20],
      lineColor: C.line,
      lineWidth: 0.1,
      valign: 'middle',
    },
    headStyles: { fillColor: C.black, textColor: C.white, fontStyle: 'bold' },
    alternateRowStyles: { fillColor: C.lightRow },
    columnStyles: {
      0: { cellWidth: 42 },
      1: { cellWidth: 54 },
      2: { cellWidth: 14, halign: 'right' },
      3: { cellWidth: 14, halign: 'center' },
      4: { cellWidth: 23, halign: 'right' },
      5: { cellWidth: 23, halign: 'right' },
    },
  })
  y = doc.lastAutoTable.finalY + 8

  // ── Totals ──────────────────────────────────────────────────────
  const boxX = PW - M - 70
  doc.setFont('helvetica', 'normal').setFontSize(10).setTextColor(...C.black)
  doc.text('Subtotal (ex VAT):', boxX, y)
  doc.text(formatGBP(quote.subtotal), PW - M, y, { align: 'right' })
  y += 6
  doc.text(`VAT (${quote.vat_rate}%):`, boxX, y)
  doc.text(formatGBP(quote.vat_amount), PW - M, y, { align: 'right' })
  y += 4

  doc.setFillColor(...C.yellow)
  doc.rect(boxX - 3, y, 73, 11, 'F')
  doc.setFont('helvetica', 'bold').setFontSize(13).setTextColor(...C.black)
  doc.text('TOTAL', boxX, y + 7.5)
  doc.text(formatGBP(quote.total_inc_vat), PW - M, y + 7.5, { align: 'right' })
  y += 20

  // ── Terms ───────────────────────────────────────────────────────
  doc.setFont('helvetica', 'normal').setFontSize(8).setTextColor(...C.grey)
  const terms = [
    `This quotation is valid for ${quote.valid_days || 30} days from the date of issue.`,
    'Prices include all labour, materials, and VAT unless otherwise stated.',
    'Unseen or concealed timber defects (including woodworm, wet rot and dry rot) not visible or accessible at the time of survey are excluded; any such works found once areas are opened up will be quoted separately.',
    'Work subject to HUBB Group Property Care Ltd standard terms.  Federation of Damp approved member.',
  ]
  terms.forEach((t) => {
    const tl = doc.splitTextToSize('• ' + t, CW)
    doc.text(tl, M, y)
    y += tl.length * 3.6 + 1.5
  })

  finalizeFooter(doc)
  return doc
}
