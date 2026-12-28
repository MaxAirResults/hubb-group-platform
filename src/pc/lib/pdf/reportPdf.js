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
  PROPERTY_TYPES,
  PROPERTY_AGES,
  TENURES,
  READING_TYPES,
  MATERIALS,
  ROOM_CONDITIONS,
  EXTERNAL_ITEMS,
  EXTERNAL_CONDITIONS,
  FRONT_OF_PROPERTY,
  EXTERNAL_TAG,
} from '../surveyOptions.js'

const lbl = (opts, v) => opts.find((o) => o.value === v)?.label || v || '—'

// Actual survey date/time — prefer when the surveyor started (stamped on first
// edit), falling back to the booked slot. Formatted for Europe/London.
function actualSurvey(job, survey) {
  const iso = survey?.started_at
  if (iso) {
    const d = new Date(iso)
    if (!Number.isNaN(d.getTime())) {
      return {
        date: new Intl.DateTimeFormat('en-GB', {
          timeZone: 'Europe/London', day: 'numeric', month: 'long', year: 'numeric',
        }).format(d),
        time: new Intl.DateTimeFormat('en-GB', {
          timeZone: 'Europe/London', hour: '2-digit', minute: '2-digit', hour12: false,
        }).format(d),
      }
    }
  }
  return { date: fmtDate(job.survey_date), time: job.survey_time || '—' }
}

function ensure(doc, y, need) {
  if (y + need > PH - 22) { doc.addPage(); return 20 }
  return y
}
function imgFormat(dataUrl = '') {
  if (dataUrl.includes('image/png')) return 'PNG'
  if (dataUrl.includes('image/webp')) return 'WEBP'
  return 'JPEG'
}
function drawFitted(doc, p, x, y, boxW, boxH) {
  doc.setFillColor(245, 245, 245)
  doc.rect(x, y, boxW, boxH, 'F')
  try {
    let w = boxW, h = boxH, ox = 0, oy = 0
    if (p.w && p.h) {
      const s = Math.min(boxW / p.w, boxH / p.h)
      w = p.w * s; h = p.h * s; ox = (boxW - w) / 2; oy = (boxH - h) / 2
    }
    doc.addImage(p.dataUrl, imgFormat(p.dataUrl), x + ox, y + oy, w, h)
  } catch { /* ignore */ }
}

// 2-up photo grid with a caption under each. Returns the new y.
function drawPhotoGrid(doc, photos, y) {
  const gap = 6
  const cellW = (CW - gap) / 2
  const cellH = cellW * 0.95
  let col = 0
  for (const p of photos) {
    if (col === 0) y = ensure(doc, y, cellH + 14)
    const x = M + col * (cellW + gap)
    drawFitted(doc, p, x, y, cellW, cellH)
    doc.setFont('helvetica', 'normal').setFontSize(8).setTextColor(...C.grey)
    if (p.caption) doc.text(doc.splitTextToSize(p.caption, cellW), x, y + cellH + 4)
    col++
    if (col === 2) { col = 0; y += cellH + 14 }
  }
  if (col === 1) y += cellH + 14
  return y
}

// Insurer/loss-adjuster grade survey report.
// Surveyor accreditations printed in the report declaration. Used as the source
// of truth until each surveyor's profile carries its own `qualifications`; an
// explicit surveyorQualifications argument (from the profile) always wins.
const SURVEYOR_QUALIFICATIONS = {
  'Terry Webb': 'PCA Certificated Surveyor in Timber & Dampness in Buildings (CSTDB)',
}

// data = { job, survey, photos:[{dataUrl,w,h,room_name,caption}], surveyorName, surveyorQualifications }
export function generateReportPdf({ job, survey, photos = [], surveyorName, surveyorQualifications }) {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' })
  const surveyedAt = actualSurvey(job, survey)
  let y = drawHeader(doc, {
    title: 'DAMP & MOULD SURVEY REPORT',
    details: [`Report reference: ${job.job_number}`, `Survey date: ${surveyedAt.date}`],
  })

  let s = 0
  const sec = (title) => { y = sectionHeading(doc, `${++s}. ${title}`, y) }

  // ── Front of property photo (top of report) ──────────────────────
  const front = photos.find((p) => p.room_name === FRONT_OF_PROPERTY)
  if (front) {
    const h = 78
    drawFitted(doc, front, M, y, CW, h)
    doc.setFont('helvetica', 'italic').setFontSize(8).setTextColor(...C.grey)
    doc.text('Front of property', M, y + h + 4)
    y += h + 10
  }

  // ── 1. Property details ──────────────────────────────────────────
  sec('Property Details')
  autoTable(doc, {
    startY: y, margin: { left: M, right: M }, theme: 'grid',
    body: [
      ['Property address', job.property_address || '—'],
      ['Postcode', job.property_postcode || '—'],
      ['Property type', lbl(PROPERTY_TYPES, job.property_type)],
      ['Estimated age', lbl(PROPERTY_AGES, job.property_age)],
      ['Tenure', lbl(TENURES, job.tenure)],
      ['Survey date', surveyedAt.date],
      ['Survey time', surveyedAt.time],
      ['Surveyor', surveyorName || '—'],
    ],
    styles: { fontSize: 9.5, cellPadding: 2.2, lineColor: C.line, lineWidth: 0.1 },
    columnStyles: {
      0: { cellWidth: 50, fontStyle: 'bold', textColor: C.grey, fillColor: [250, 250, 250] },
      1: { cellWidth: CW - 50 },
    },
  })
  y = doc.lastAutoTable.finalY + 8

  // ── 2. Scope ─────────────────────────────────────────────────────
  y = ensure(doc, y, 36)
  sec('Scope of Survey')
  const instrument = survey.room_readings?.[0]?.reading_type
    ? lbl(READING_TYPES, survey.room_readings[0].reading_type) : 'calibrated moisture'
  doc.setFont('helvetica', 'normal').setFontSize(10).setTextColor(...C.black)
  const scope = `This survey was conducted to assess the presence, type, and severity of dampness and/or mould growth at the above property. The survey comprised a visual inspection of all accessible internal and external areas, moisture readings using a ${instrument} meter, and photographic evidence. All readings and findings are recorded below.`
  const sw = doc.splitTextToSize(scope, CW)
  doc.text(sw, M, y); y += sw.length * 4.8 + 6

  // ── 3. Findings ──────────────────────────────────────────────────
  y = ensure(doc, y, 30)
  sec('Findings')
  doc.setFont('helvetica', 'normal').setFontSize(10).setTextColor(...C.black)
  const damps = (survey.damp_type || []).map((d) => lbl(DAMP_TYPES, d)).join(', ') || '—'
  doc.text(`Damp type(s) identified: ${damps}`, M, y); y += 5.5
  doc.text(`Overall severity: ${lbl(SEVERITIES, survey.severity)}`, M, y); y += 5.5
  const cause = doc.splitTextToSize(`Primary cause: ${survey.primary_cause || '—'}`, CW)
  doc.text(cause, M, y); y += cause.length * 4.8 + 3
  if (survey.technical_findings) {
    doc.setFont('helvetica', 'bold').text('Technical findings:', M, y); y += 5
    doc.setFont('helvetica', 'normal')
    const tf = doc.splitTextToSize(survey.technical_findings, CW)
    y = ensure(doc, y, tf.length * 4.8); doc.text(tf, M, y); y += tf.length * 4.8 + 6
  }
  if (survey.condition_on_day) {
    y = ensure(doc, y, 16)
    doc.setFont('helvetica', 'bold').text('Condition on the day of survey:', M, y); y += 5
    doc.setFont('helvetica', 'normal')
    const cd = doc.splitTextToSize(survey.condition_on_day, CW)
    y = ensure(doc, y, cd.length * 4.8); doc.text(cd, M, y); y += cd.length * 4.8 + 6
  }
  if (survey.owner_comments) {
    y = ensure(doc, y, 16)
    doc.setFont('helvetica', 'bold').text('Owner comments:', M, y); y += 5
    doc.setFont('helvetica', 'normal')
    const oc = doc.splitTextToSize(survey.owner_comments, CW)
    y = ensure(doc, y, oc.length * 4.8); doc.text(oc, M, y); y += oc.length * 4.8 + 6
  }

  // ── Timber inspection (PCA timber & damp surveyors) ───────────────
  if (survey.timber_visible || survey.timber_hidden || survey.timber_access) {
    y = ensure(doc, y, 24)
    sec('Timber Inspection')
    doc.setFont('helvetica', 'normal').setFontSize(10).setTextColor(...C.black)
    const timberPart = (label, text) => {
      if (!text) return
      y = ensure(doc, y, 16)
      doc.setFont('helvetica', 'bold').text(label, M, y); y += 5
      doc.setFont('helvetica', 'normal')
      const t = doc.splitTextToSize(text, CW)
      y = ensure(doc, y, t.length * 4.8); doc.text(t, M, y); y += t.length * 4.8 + 6
    }
    timberPart('Visible timbers:', survey.timber_visible)
    timberPart('Hidden / concealed timbers:', survey.timber_hidden)
    timberPart('Access / limitations:', survey.timber_access)
  }

  // ── Occupant health ───────────────────────────────────────────────
  y = ensure(doc, y, 24)
  sec('Occupant Health')
  doc.setFont('helvetica', 'normal').setFontSize(10).setTextColor(...C.black)
  if (survey.respiratory_concern === true) {
    doc.setFont('helvetica', 'bold').setTextColor(...C.black)
    doc.text('A respiratory illness or health vulnerability was reported.', M, y); y += 5.5
    doc.setFont('helvetica', 'normal')
    if (survey.respiratory_detail) {
      const dl = doc.splitTextToSize(survey.respiratory_detail, CW); doc.text(dl, M, y); y += dl.length * 4.8
    }
    if (survey.respiratory_count) { doc.text(`Occupants affected: ${survey.respiratory_count}`, M, y); y += 5.5 }
  } else if (survey.respiratory_concern === false) {
    doc.text('No respiratory illness or health vulnerability was reported by occupants.', M, y); y += 5.5
  } else {
    doc.text('Not recorded.', M, y); y += 5.5
  }
  y += 3

  // ── 5. Room-by-room inspection: each room's readings + its photos ─
  sec('Room-by-Room Inspection')
  const rooms = survey.room_readings || []
  const usedTags = new Set([FRONT_OF_PROPERTY])
  const usedPhotos = new Set() // render each photo once, even if rooms share a name
  if (rooms.length) {
    rooms.forEach((r, i) => {
      y = ensure(doc, y, 34)
      doc.setFont('helvetica', 'bold').setFontSize(11).setTextColor(...C.black)
      doc.text(`${i + 1}. ${r.name || 'Room'}`, M, y); y += 5
      autoTable(doc, {
        startY: y, margin: { left: M, right: M },
        head: [['Moisture %', 'Reading', 'Material', 'RH %', 'Temp °C', 'Condition']],
        body: [[r.moisture_reading ?? '—', lbl(READING_TYPES, r.reading_type), lbl(MATERIALS, r.material),
          r.relative_humidity ?? '—', r.temperature ?? '—', lbl(ROOM_CONDITIONS, r.condition)]],
        styles: { fontSize: 8.5, cellPadding: 1.8, lineColor: C.line, lineWidth: 0.1 },
        headStyles: { fillColor: C.yellow, textColor: C.black, fontStyle: 'bold' },
      })
      y = doc.lastAutoTable.finalY + 3
      if (r.notes) {
        doc.setFont('helvetica', 'normal').setFontSize(9).setTextColor(...C.black)
        const nl = doc.splitTextToSize(`Notes: ${r.notes}`, CW)
        y = ensure(doc, y, nl.length * 4.4); doc.text(nl, M, y); y += nl.length * 4.4 + 2
      }
      if (r.name) {
        usedTags.add(r.name)
        const rp = photos.filter((p) => p.room_name === r.name && !usedPhotos.has(p))
        rp.forEach((p) => usedPhotos.add(p))
        if (rp.length) y = drawPhotoGrid(doc, rp, y)
      }
      y += 5
    })
  } else {
    doc.setFont('helvetica', 'italic').setFontSize(10).text('No room readings recorded.', M, y); y += 8
  }

  // ── 6. External inspection (+ external photos) ───────────────────
  y = ensure(doc, y, 30)
  sec('External Inspection')
  usedTags.add(EXTERNAL_TAG)
  const extData = survey.externals || {}
  autoTable(doc, {
    startY: y, margin: { left: M, right: M },
    head: [['Element', 'Condition', 'Notes']],
    body: EXTERNAL_ITEMS.map((it) => {
      const v = extData[it.key] || {}
      return [it.label, lbl(EXTERNAL_CONDITIONS, v.condition), v.notes || '—']
    }),
    styles: { fontSize: 8.5, cellPadding: 1.8, lineColor: C.line, lineWidth: 0.1 },
    headStyles: { fillColor: C.yellow, textColor: C.black, fontStyle: 'bold' },
    alternateRowStyles: { fillColor: C.lightRow },
    columnStyles: { 0: { cellWidth: 55 }, 1: { cellWidth: 28 }, 2: { cellWidth: CW - 83 } },
  })
  y = doc.lastAutoTable.finalY + 5
  if (extData.general_notes) {
    doc.setFont('helvetica', 'normal').setFontSize(9.5).setTextColor(...C.black)
    const gn = doc.splitTextToSize(`Notes: ${extData.general_notes}`, CW)
    y = ensure(doc, y, gn.length * 4.6); doc.text(gn, M, y); y += gn.length * 4.6 + 4
  }
  const extPhotos = photos.filter((p) => p.room_name === EXTERNAL_TAG && !usedPhotos.has(p))
  extPhotos.forEach((p) => usedPhotos.add(p))
  if (extPhotos.length) y = drawPhotoGrid(doc, extPhotos, y)
  y += 2

  // ── Moisture mapping (optional colour-coded wall diagrams) ───────
  const maps = (survey.moisture_maps || []).filter(
    (w) => w && w.cells && Object.keys(w.cells).length
  )
  if (maps.length) {
    y = ensure(doc, y, 40)
    sec('Moisture Mapping')
    doc.setFont('helvetica', 'normal').setFontSize(9).setTextColor(...C.black)
    doc.text('Green = dry · Red = damp. Figures show surface temperature (°C) and moisture reading (%).', M, y)
    y += 6
    for (const w of maps) {
      const cols = w.cols || 4
      const rows = w.rows || 3
      const cell = Math.min(20, CW / cols)
      const gridH = cell * rows
      y = ensure(doc, y, gridH + 12)
      doc.setFont('helvetica', 'bold').setFontSize(10).setTextColor(...C.black)
      doc.text(w.label || 'Wall', M, y)
      y += 3
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const cd = w.cells[`${r}-${c}`]
          const fill = cd?.state === 'dry' ? [34, 197, 94] : cd?.state === 'damp' ? [239, 68, 68] : [235, 235, 235]
          const x = M + c * cell
          const yy = y + r * cell
          doc.setFillColor(...fill)
          doc.setDrawColor(255, 255, 255)
          doc.setLineWidth(0.5)
          doc.rect(x, yy, cell, cell, 'FD')
          if (cd?.temp || cd?.moisture) {
            doc.setFont('helvetica', 'bold').setFontSize(6).setTextColor(0, 0, 0)
            let ty = yy + cell / 2 - (cd?.state === 'damp' && cd?.moisture && cd?.temp ? 1 : -1)
            if (cd?.temp) { doc.text(`${cd.temp}°`, x + cell / 2, ty, { align: 'center' }); ty += 3 }
            if (cd?.state === 'damp' && cd?.moisture) doc.text(`${cd.moisture}%`, x + cell / 2, ty, { align: 'center' })
          }
        }
      }
      y += gridH + 8
    }
  }

  // ── 7. Additional photos (any not tied to a room/external/front) ─
  const extra = photos.filter((p) => !usedPhotos.has(p) && !usedTags.has(p.room_name))
  if (extra.length) {
    y = ensure(doc, y, 20)
    sec('Additional Photos')
    y = drawPhotoGrid(doc, extra, y)
    y += 2
  }

  // ── 8. Recommendations ───────────────────────────────────────────
  y = ensure(doc, y, 28)
  sec('Recommendations')
  const recs = survey.recommendations || []
  if (recs.length) {
    doc.setFontSize(10).setTextColor(...C.black)
    recs.forEach((r, i) => {
      const head = `${i + 1}. ${r.work_item || '—'}${r.urgency ? `   (${r.urgency} priority)` : ''}`
      const hl = doc.splitTextToSize(head, CW)
      y = ensure(doc, y, hl.length * 5 + (r.specification ? 10 : 4))
      doc.setFont('helvetica', 'bold').text(hl, M, y); y += hl.length * 5
      if (r.specification) {
        doc.setFont('helvetica', 'normal')
        const sl = doc.splitTextToSize(r.specification, CW - 5); doc.text(sl, M + 5, y); y += sl.length * 4.8
      }
      y += 3
    })
  } else {
    doc.setFont('helvetica', 'italic').setFontSize(10).text('No recommendations recorded.', M, y); y += 8
  }

  // ── Conclusion (surveyor's closing statement) ────────────────────
  if (survey.conclusion) {
    y = ensure(doc, y, 30)
    sec('Conclusion')
    doc.setFont('helvetica', 'normal').setFontSize(10).setTextColor(...C.black)
    const cl = doc.splitTextToSize(survey.conclusion, CW)
    y = ensure(doc, y, cl.length * 4.8)
    doc.text(cl, M, y); y += cl.length * 4.8 + 6
  }

  // ── Terms & limitations ──────────────────────────────────────────
  y = ensure(doc, y, 40)
  sec('Terms & Limitations')
  doc.setFont('helvetica', 'normal').setFontSize(8.5).setTextColor(...C.grey)
  const terms = [
    'This survey is a visual, non-destructive inspection of readily accessible areas only. We cannot inspect concealed or covered timbers, or areas obscured by finishes, fixtures, floor coverings, insulation or stored belongings.',
    'This report and any accompanying quotation do not cover, and no liability is accepted for, unseen or latent defects including woodworm, wet rot and dry rot that were not visible or accessible at the time of survey.',
    'Should concealed timber decay or dry rot be found once works commence or areas are opened up, any additional remedial works will be quoted separately.',
  ]
  terms.forEach((t) => {
    const tl = doc.splitTextToSize('• ' + t, CW)
    y = ensure(doc, y, tl.length * 4.2 + 2); doc.text(tl, M, y); y += tl.length * 4.2 + 2
  })
  y += 4

  // ── 10. Surveyor declaration ─────────────────────────────────────
  y = ensure(doc, y, 60)
  sec('Surveyor Declaration')
  doc.setFont('helvetica', 'normal').setFontSize(10).setTextColor(...C.black)
  const decl = `I confirm that this report accurately reflects the findings of my survey carried out at the above property on ${surveyedAt.date}. This report has been prepared in accordance with recognised industry guidance for damp and mould assessment and is suitable for submission to insurers, loss adjusters, and housing authorities.`
  const dl = doc.splitTextToSize(decl, CW)
  doc.text(dl, M, y); y += dl.length * 4.8 + 6
  if (survey.surveyor_signature) {
    try { doc.addImage(survey.surveyor_signature, 'PNG', M, y, 55, 22) } catch { /* ignore */ }
  }
  y += 26
  doc.setDrawColor(...C.line).setLineWidth(0.2); doc.line(M, y, M + 60, y); y += 4.5
  doc.setFontSize(9.5).setTextColor(...C.black)
  doc.text(`Surveyor: ${surveyorName || '—'}`, M, y); y += 5
  doc.text(`Date: ${fmtDate(survey.completed_at || job.survey_date)}`, M, y); y += 5
  // Each surveyor's own accreditation. Printed only when set, so a report
  // never stamps an unverified credential against a surveyor's name.
  const quals = surveyorQualifications || SURVEYOR_QUALIFICATIONS[surveyorName] || ''
  if (quals) doc.text(`Qualifications: ${quals}`, M, y)

  finalizeFooter(doc)
  return doc
}
