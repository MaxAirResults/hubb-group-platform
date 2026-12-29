import { jsPDF } from 'jspdf'
import autoTable from 'jspdf-autotable'
import { C, M, PW, CW, fmtDate, drawHeader, finalizeFooter } from './pdfCommon.js'
import { CUSTOMER_TYPES, PROPERTY_TYPES, BUILT, WALLS, NOTICED, CHECKS, CAUSES, OUTCOMES, NEXT_STEPS, labelOf, labelsOf } from '../surveySheet.js'

const tick = (on) => (on ? '[x] ' : '[ ] ')

// The customer's copy of the free survey sheet, laid out like the paper pad.
export function generateSurveySheetPdf({ job, sd, surveyorName }) {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' })
  const sheet = sd?.sheet || {}
  let y = drawHeader(doc, { title: 'SURVEY SHEET', details: [job.job_number, `Date: ${fmtDate(job.survey_date || new Date())}`, `Surveyor: ${surveyorName || '-'}`] })

  doc.setFillColor(...C.yellow); doc.rect(M, y - 4, CW, 7, 'F')
  doc.setFont('helvetica', 'bold').setFontSize(8).setTextColor(...C.black)
  doc.text('Free, no obligation survey   ·   Honest findings, explained on the day   ·   Fixed prices, no hidden extras   ·   Local specialists', PW / 2, y + 0.8, { align: 'center' })
  y += 9

  const bar = (t) => { if (y > 265) { doc.addPage(); y = 20 } doc.setFillColor(...C.black); doc.rect(M, y, CW, 6, 'F'); doc.setFont('helvetica', 'bold').setFontSize(9).setTextColor(...C.white); doc.text(t.toUpperCase(), M + 2, y + 4.2); y += 9 }
  const line = (t) => { doc.setFont('helvetica', 'normal').setFontSize(9).setTextColor(...C.black); const w = doc.splitTextToSize(t, CW); doc.text(w, M, y); y += w.length * 4.3 + 1.5 }
  const ticks = (opts, chosen, perLine = 4) => {
    const sel = Array.isArray(chosen) ? chosen : chosen ? [chosen] : []
    const items = opts.map(([k, l]) => tick(sel.includes(k)) + l)
    for (let i = 0; i < items.length; i += perLine) { doc.setFont('helvetica', 'normal').setFontSize(8.5).setTextColor(...C.black); const row = items.slice(i, i + perLine); row.forEach((t, j) => doc.text(t, M + j * (CW / perLine), y)); y += 4.5 }
    y += 1
  }

  bar('Customer and property')
  line(`${job.customer_name}   ·   ${job.customer_phone || ''}   ·   ${job.customer_email || ''}`)
  line(`${job.property_address}, ${job.property_postcode}`)
  line(`Customer is: ${labelOf(CUSTOMER_TYPES, job.customer_type) || '-'}    Property: ${labelOf(PROPERTY_TYPES, job.property_type) || '-'}    Built: ${labelOf(BUILT, job.property_age) || '-'}    Walls: ${labelOf(WALLS, job.wall_type) || '-'}`)

  bar('What the customer has noticed'); ticks(NOTICED, sheet.noticed)
  if (sheet.noticed_duration || sheet.tried) line(`How long: ${sheet.noticed_duration || '-'}    Tried so far: ${sheet.tried || '-'}`)

  bar('Checks carried out'); ticks(CHECKS, sheet.checks)
  line(`Room humidity: ${sheet.humidity ? sheet.humidity + '%' : '-'}    Room temperature: ${sheet.temperature ? sheet.temperature + '°C' : '-'}`)

  bar('Findings, room by room')
  const rows = (sd?.room_readings || []).filter((r) => r.name || r.notes)
  autoTable(doc, {
    startY: y, margin: { left: M, right: M },
    head: [['Room or area', 'What was found', 'Moisture %', 'Severity', 'Likely cause']],
    body: rows.length ? rows.map((r) => [r.name || '', r.notes || '', r.moisture_reading ?? '', r.severity || '', r.cause || '']) : [['-', 'Nothing recorded', '', '', '']],
    styles: { fontSize: 8.5, cellPadding: 2, textColor: [20, 20, 20], lineColor: C.line, lineWidth: 0.1 },
    headStyles: { fillColor: [235, 235, 235], textColor: C.black, fontStyle: 'bold' },
    columnStyles: { 0: { cellWidth: 32 }, 1: { cellWidth: 70 }, 2: { cellWidth: 20, halign: 'right' }, 3: { cellWidth: 16, halign: 'center' }, 4: { cellWidth: 32 } },
  })
  y = doc.lastAutoTable.finalY + 6

  bar('Main cause'); ticks(CAUSES, sheet.main_causes)
  bar('What we recommend'); line(sheet.recommend || '-'); ticks(OUTCOMES, sheet.outcome, 2)
  bar('Next step'); ticks(NEXT_STEPS, sheet.next_step, 3)
  line(`${sheet.next_step === 'price_today' && sheet.price_given ? `Price given today: £${Number(sheet.price_given).toFixed(2)} inc VAT    ` : ''}${sheet.follow_up_on ? `Follow up on: ${fmtDate(sheet.follow_up_on)}    ` : ''}${sheet.paper_order_no ? `Order form no: ${sheet.paper_order_no}` : ''}` || ' ')

  if (y > 235) { doc.addPage(); y = 20 }
  y += 4
  const sigW = 60, sigH = 18
  if (sd?.surveyor_signature) { try { doc.addImage(sd.surveyor_signature, 'PNG', M, y, sigW, sigH) } catch { /* skip */ } }
  if (sd?.customer_signature) { try { doc.addImage(sd.customer_signature, 'PNG', PW - M - sigW, y, sigW, sigH) } catch { /* skip */ } }
  y += sigH + 2
  doc.setDrawColor(...C.line).line(M, y, M + sigW, y); doc.line(PW - M - sigW, y, PW - M, y)
  doc.setFont('helvetica', 'normal').setFontSize(8).setTextColor(...C.grey)
  doc.text(`Surveyor signature${surveyorName ? ` - ${surveyorName}` : ''}`, M, y + 4); doc.text('Customer signature', PW - M - sigW, y + 4)
  y += 10
  const w = doc.splitTextToSize("The customer's signature confirms that the surveyor visited and explained these findings. It is not an agreement to any works. This sheet records what was seen and measured on the day of the visit. It is not a formal written survey report.", CW)
  doc.text(w, M, y)
  finalizeFooter(doc)
  return doc
}
