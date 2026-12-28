import { jsPDF } from 'jspdf'
import autoTable from 'jspdf-autotable'
import { C, M, PW, fmtDate, formatGBP, drawHeader, sectionHeading, finalizeFooter } from './pdfCommon.js'

// Internal payroll statements for surveyors.
//  kind 'surveys'    — fortnightly: £150 per completed survey
//  kind 'commission' — monthly: 5% of paid remedial works
// surveyors: [{ name, items: [...], total }]
//   surveys item:    { job_number, customer, date }
//   commission item: { job_number, customer, worksValue, commission }
export function generatePayStatementPdf({ kind, periodLabel, surveyors }) {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' })
  const isSurveys = kind === 'surveys'
  const title = isSurveys ? 'Survey Fees Statement' : 'Commission Statement'
  let y = drawHeader(doc, {
    title,
    details: [`Period: ${periodLabel}`, `Generated: ${fmtDate(new Date())}`],
  })

  let grand = 0
  const withRows = surveyors.filter((s) => s.items.length)

  if (!withRows.length) {
    doc.setFont('helvetica', 'normal').setFontSize(11).setTextColor(...C.grey)
    doc.text('No entries for this period.', M, y + 4)
  }

  for (const s of withRows) {
    if (y > 250) { doc.addPage(); y = 20 }
    y = sectionHeading(doc, s.name, y)

    const head = isSurveys
      ? [['Job', 'Customer', 'Date', 'Fee']]
      : [['Job', 'Customer', 'Works (ex VAT)', 'Commission (5%)']]
    const body = s.items.map((it) =>
      isSurveys
        ? [it.job_number, it.customer, it.date ? fmtDate(it.date) : '—', formatGBP(150)]
        : [it.job_number, it.customer, formatGBP(it.worksValue), formatGBP(it.commission)]
    )
    autoTable(doc, {
      startY: y,
      margin: { left: M, right: M },
      head,
      body,
      styles: { fontSize: 9, cellPadding: 2, lineColor: C.line, lineWidth: 0.1 },
      headStyles: { fillColor: C.yellow, textColor: C.black, fontStyle: 'bold' },
      alternateRowStyles: { fillColor: C.lightRow },
      columnStyles: { 3: { halign: 'right' }, 2: isSurveys ? {} : { halign: 'right' } },
    })
    y = doc.lastAutoTable.finalY + 4

    const label = isSurveys ? `${s.items.length} survey(s) — total` : 'Commission total'
    doc.setFont('helvetica', 'bold').setFontSize(10).setTextColor(...C.black)
    doc.text(label, M, y)
    doc.text(formatGBP(s.total), PW - M, y, { align: 'right' })
    y += 10
    grand += s.total
  }

  if (withRows.length) {
    if (y > 260) { doc.addPage(); y = 20 }
    doc.setDrawColor(...C.yellow).setLineWidth(0.5)
    doc.line(M, y, PW - M, y)
    y += 7
    doc.setFont('helvetica', 'bold').setFontSize(12).setTextColor(...C.black)
    doc.text(isSurveys ? 'Total survey fees' : 'Total commission', M, y)
    doc.text(formatGBP(grand), PW - M, y, { align: 'right' })
  }

  finalizeFooter(doc)
  return doc
}
