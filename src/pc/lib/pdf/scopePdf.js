import { jsPDF } from 'jspdf'
import autoTable from 'jspdf-autotable'
import {
  C,
  M,
  PW,
  PH,
  CW,
  fmtDate,
  drawHeader,
  sectionHeading,
  finalizeFooter,
} from './pdfCommon.js'
import {
  DAMP_TYPES,
  SEVERITIES,
  READING_TYPES,
  MATERIALS,
  ROOM_CONDITIONS,
  EXTERNAL_ITEMS,
  EXTERNAL_CONDITIONS,
} from '../surveyOptions.js'

const lbl = (opts, v) => opts.find((o) => o.value === v)?.label || v || '—'

function ensure(doc, y, need) {
  if (y + need > PH - 22) { doc.addPage(); return 20 }
  return y
}

// Draw wrapped lines, flowing onto new pages line-by-line so a long note packs
// tightly and never overflows the page or leaves a big gap.
function drawParagraph(doc, lines, x, y, lineH) {
  for (const line of lines) {
    y = ensure(doc, y, lineH)
    doc.text(line, x, y)
    y += lineH
  }
  return y
}

// Internal works-instruction sheet for the remedial team. NO prices.
// data = { job, survey, lines, surveyorName }
export function generateScopePdf({ job, survey, lines = [], surveyorName }) {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' })
  let y = drawHeader(doc, {
    title: 'SCOPE OF WORKS',
    details: [job.job_number, `Survey date: ${fmtDate(job.survey_date)}`],
  })

  // Internal label
  doc.setFillColor(...C.black)
  doc.rect(M, y - 4.5, 60, 6, 'F')
  doc.setFont('helvetica', 'bold').setFontSize(8).setTextColor(...C.white)
  doc.text('INTERNAL — REMEDIAL WORKS', M + 2.5, y)
  y += 9

  // ── Property / job ───────────────────────────────────────────────
  doc.setFont('helvetica', 'normal').setFontSize(9).setTextColor(...C.grey)
  doc.text('Property:', M, y)
  doc.setFont('helvetica', 'bold').setFontSize(12).setTextColor(...C.black)
  doc.text(job.customer_name || '—', M, y + 6)
  doc.setFont('helvetica', 'normal').setFontSize(10)
  doc.text(
    `${job.property_address || '—'}${job.property_postcode ? ', ' + job.property_postcode : ''}`,
    M,
    y + 11
  )
  // Right column — surveyor + blanks to fill on site
  doc.setFontSize(10).setTextColor(...C.black)
  doc.text(`Surveyor: ${surveyorName || '—'}`, PW - M, y + 6, { align: 'right' })
  doc.text('Works team: ______________', PW - M, y + 11, { align: 'right' })
  doc.text('Start date: ______________', PW - M, y + 16, { align: 'right' })
  y += 23

  // ── Estimated duration (headline timescale) ──────────────────────
  doc.setFillColor(...C.yellow)
  doc.rect(M, y, CW, 11, 'F')
  doc.setFont('helvetica', 'bold').setFontSize(11).setTextColor(...C.black)
  doc.text('Estimated duration of works:', M + 3, y + 7)
  doc.setFontSize(12)
  doc.text(survey.works_duration || 'Not specified', M + 74, y + 7)
  y += 18

  // ── Summary ──────────────────────────────────────────────────────
  y = sectionHeading(doc, 'Summary', y)
  doc.setFont('helvetica', 'normal').setFontSize(10).setTextColor(...C.black)
  const damps = (survey.damp_type || []).map((d) => lbl(DAMP_TYPES, d)).join(', ') || '—'
  doc.text(`Issue: ${damps}    ·    Severity: ${lbl(SEVERITIES, survey.severity)}`, M, y)
  y += 5.5
  if (survey.primary_cause) {
    const w = doc.splitTextToSize(`Cause: ${survey.primary_cause}`, CW)
    y = drawParagraph(doc, w, M, y, 4.8) + 2
  }
  y += 3

  // ── Health & safety (only if flagged on the survey) ──────────────
  if (survey.respiratory_concern) {
    const detail = (survey.respiratory_detail || '').trim().replace(/[.\s]+$/, '')
    const hsText = `Occupant has a reported respiratory illness / health vulnerability${detail ? ' — ' + detail : ''}. Take appropriate precautions when disturbing mould-affected areas: FFP3 mask, gloves, containment and adequate ventilation.`
    const hsLines = doc.splitTextToSize(hsText, CW - 6)
    const boxH = hsLines.length * 4.6 + 10
    y = ensure(doc, y, boxH + 4)
    doc.setFillColor(255, 244, 244)
    doc.setDrawColor(200, 80, 80).setLineWidth(0.3)
    doc.rect(M, y, CW, boxH, 'FD')
    doc.setFont('helvetica', 'bold').setFontSize(9.5).setTextColor(180, 40, 40)
    doc.text('HEALTH & SAFETY', M + 3, y + 5.5)
    doc.setFont('helvetica', 'normal').setFontSize(9).setTextColor(60, 20, 20)
    doc.text(hsLines, M + 3, y + 11)
    y += boxH + 6
  }

  // ── Works to carry out (from the quote lines — NO prices) ────────
  y = ensure(doc, y, 24)
  y = sectionHeading(doc, 'Works to Carry Out', y)
  const works =
    lines && lines.length
      ? lines.map((l, i) => [String(i + 1), l.description || '', l.specification || '', String(l.quantity ?? ''), l.unit || ''])
      : (survey.recommendations || []).map((r, i) => [String(i + 1), r.work_item || '', r.specification || '', '', ''])
  if (works.length) {
    autoTable(doc, {
      startY: y,
      margin: { left: M, right: M },
      head: [['#', 'Task', 'Specification', 'Qty', 'Unit']],
      body: works,
      styles: { fontSize: 9, cellPadding: 2.2, textColor: [20, 20, 20], lineColor: C.line, lineWidth: 0.1, valign: 'top' },
      headStyles: { fillColor: C.black, textColor: C.white, fontStyle: 'bold' },
      alternateRowStyles: { fillColor: C.lightRow },
      columnStyles: {
        0: { cellWidth: 8, halign: 'center' },
        1: { cellWidth: 46 },
        2: { cellWidth: 88 },
        3: { cellWidth: 14, halign: 'right' },
        4: { cellWidth: 14, halign: 'center' },
      },
    })
    y = doc.lastAutoTable.finalY + 8
  } else {
    doc.setFont('helvetica', 'italic').setFontSize(10).setTextColor(...C.grey)
    doc.text('No works recorded.', M, y)
    y += 8
  }

  // ── Estimated materials (surveyor's list, for ordering) ──────────
  const mats = (survey.materials || []).filter((m) => (m.item || '').trim())
  if (mats.length) {
    y = ensure(doc, y, 22)
    y = sectionHeading(doc, 'Estimated Materials', y)
    autoTable(doc, {
      startY: y,
      margin: { left: M, right: M },
      head: [['Material', 'Qty', 'Unit']],
      body: mats.map((m) => [m.item || '', String(m.quantity ?? ''), m.unit || '']),
      styles: { fontSize: 9, cellPadding: 2.2, textColor: [20, 20, 20], lineColor: C.line, lineWidth: 0.1 },
      headStyles: { fillColor: C.black, textColor: C.white, fontStyle: 'bold' },
      alternateRowStyles: { fillColor: C.lightRow },
      columnStyles: {
        0: { cellWidth: 128 },
        1: { cellWidth: 21, halign: 'right' },
        2: { cellWidth: 21 },
      },
    })
    y = doc.lastAutoTable.finalY + 8
  }

  // ── Room-by-room notes ───────────────────────────────────────────
  const rooms = survey.room_readings || []
  if (rooms.length) {
    y = ensure(doc, y, 20)
    y = sectionHeading(doc, 'Room-by-Room Notes', y)
    for (const r of rooms) {
      const noteLines = r.notes ? doc.splitTextToSize(r.notes, CW) : []
      // Keep the heading with the first few lines of its notes so it never
      // orphans at the foot of a page (the cause of the big gaps).
      y = ensure(doc, y, 11 + Math.min(noteLines.length, 4) * 4.4)
      doc.setFont('helvetica', 'bold').setFontSize(10).setTextColor(...C.black)
      doc.text(r.name || 'Room', M, y)
      y += 5
      const meta = [
        r.moisture_reading !== '' && r.moisture_reading != null ? `Moisture ${r.moisture_reading}%` : null,
        r.reading_type ? lbl(READING_TYPES, r.reading_type) : null,
        r.material ? lbl(MATERIALS, r.material) : null,
        r.condition ? lbl(ROOM_CONDITIONS, r.condition) : null,
      ].filter(Boolean).join('    ·    ')
      if (meta) {
        doc.setFont('helvetica', 'normal').setFontSize(9).setTextColor(...C.grey)
        doc.text(meta, M, y)
        y += 4.5
      }
      if (noteLines.length) {
        doc.setFont('helvetica', 'normal').setFontSize(9).setTextColor(...C.black)
        y = drawParagraph(doc, noteLines, M, y, 4.4) + 3
      } else {
        y += 1.5
      }
    }
    y += 2
  }

  // ── External works / defects (only items needing attention) ──────
  const ext = survey.externals || {}
  const extRows = EXTERNAL_ITEMS
    .map((it) => ({ it, v: ext[it.key] || {} }))
    .filter(({ v }) => (v.condition && v.condition !== 'good' && v.condition !== 'na') || v.notes)
  if (extRows.length || ext.general_notes) {
    y = ensure(doc, y, 22)
    y = sectionHeading(doc, 'External Works / Defects', y)
    if (extRows.length) {
      autoTable(doc, {
        startY: y,
        margin: { left: M, right: M },
        head: [['Element', 'Condition', 'Notes']],
        body: extRows.map(({ it, v }) => [it.label, lbl(EXTERNAL_CONDITIONS, v.condition), v.notes || '—']),
        styles: { fontSize: 9, cellPadding: 2.2, textColor: [20, 20, 20], lineColor: C.line, lineWidth: 0.1, valign: 'top' },
        headStyles: { fillColor: C.black, textColor: C.white, fontStyle: 'bold' },
        alternateRowStyles: { fillColor: C.lightRow },
        columnStyles: { 0: { cellWidth: 55 }, 1: { cellWidth: 25 }, 2: { cellWidth: 90 } },
      })
      y = doc.lastAutoTable.finalY + 6
    }
    if (ext.general_notes) {
      doc.setFont('helvetica', 'normal').setFontSize(9).setTextColor(...C.black)
      const w = doc.splitTextToSize(`General: ${ext.general_notes}`, CW)
      y = drawParagraph(doc, w, M, y, 4.4) + 4
    }
  }

  // ── Completion sign-off ──────────────────────────────────────────
  y = ensure(doc, y, 34)
  y = sectionHeading(doc, 'Completion Sign-off', y)
  doc.setFont('helvetica', 'normal').setFontSize(10).setTextColor(...C.black)
  doc.text('Works completed by: ______________________', M, y + 4)
  doc.text('Date: ______________', PW - M, y + 4, { align: 'right' })
  y += 13
  doc.text('Signature: ______________________', M, y + 4)
  y += 12
  doc.setFontSize(9).setTextColor(...C.grey)
  doc.text('Notes / variations: ________________________________________________________', M, y + 4)

  finalizeFooter(doc)
  return doc
}
