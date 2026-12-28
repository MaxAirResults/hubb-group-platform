import { newDoc, drawHeader, finalizeFooter, ensure, h1, h2, label, para, kvGrid, box, photoGrid, dateTime, C, M, PW, CW, hex } from './common.js'

// The Leak Detection Report as a PDF: same sections, numbering and photo
// placement as the on-screen document and the old report (cover, 1.1-1.5,
// 2. media summary). photos = [{step, data, w, h, caption}] in section order.
const L = {
  property_type: { house: 'House', flat: 'Flat', bungalow: 'Bungalow', commercial: 'Commercial' },
  methods: { thermal: 'Thermal imaging', acoustic: 'Acoustic listening', tracer_gas: 'Tracer gas', moisture: 'Moisture meter', pressure: 'Pressure test', cctv: 'CCTV drain camera', dye: 'Dye test', endoscope: 'Endoscope' },
  cause: { corroded_pipe: 'Corroded pipework', failed_joint: 'Failed joint or fitting', screw_nail: 'Screw or nail through pipe', burst: 'Burst or split pipe', appliance_seal: 'Appliance or seal failure', waste: 'Waste or drainage', rainwater: 'Roof or rainwater ingress', mains: 'Mains supply', other: 'Other' },
  system: { heating: 'Central heating', mains: 'Mains / cold feed', hot: 'Hot water', waste: 'Waste', external: 'External' },
}
const CHECKLIST = [
  ['standing_water', 'Is there any evidence of standing water?'], ['tank_cylinder_boiler', 'Any leaks from water tank, cylinder or boiler?'],
  ['cracks', 'Any significant cracks in walls or ceilings?'], ['visible_damage', 'Any visible damage?'],
]
const ORDER = ['site', 'works', 'assessment', 'origin', 'repairs']
const tick = (v) => (v === 'yes' ? 'Yes' : v === 'no' ? 'No' : v === 'na' ? 'N/A' : '-')

export function generateLeakReportPdf({ job, report, division, engineer, photos, signature }) {
  const doc = newDoc()
  const ordered = photos.filter((p) => ORDER.includes(p.step)).sort((a, b) => ORDER.indexOf(a.step) - ORDER.indexOf(b.step)).map((p, i) => ({ ...p, n: i + 1 }))
  const by = (k) => ordered.filter((p) => p.step === k)

  let y = drawHeader(doc, division, { title: 'Leak Detection Report', subtitle: `${job.address}, ${job.postcode}`,
    details: [`Reference ${job.job_number}  ·  Inspection ${dateTime(report.submitted_at)}  ·  Engineer ${engineer || '-'}`] })

  // Cover: details left, site photo right
  const site = by('site')[0]
  const colW = site ? CW * 0.5 : CW
  const items = [{ k: 'Site', v: `${job.address}, ${job.postcode}` }, { k: 'Customer', v: job.customer_name }, { k: 'Date and time of inspection', v: dateTime(report.submitted_at) },
    { k: 'Engineer in charge', v: engineer || '-' }, { k: 'Reference', v: job.job_number }, { k: 'Property type', v: L.property_type[report.property_type] || '-' }]
  const topY = y
  // left column grid (2 cols)
  const half = colW / 2
  let yy = y
  for (let i = 0; i < items.length; i += 2) {
    items.slice(i, i + 2).forEach(({ k, v }, j) => {
      const x = M + j * half
      label(doc, k, x, yy); doc.setFont('helvetica', 'normal').setFontSize(9.5).setTextColor(...C.black)
      doc.text(doc.splitTextToSize(String(v), half - 4), x, yy + 4.5)
    })
    yy += 13
  }
  if (site) {
    const x = M + colW + 4, w = CW - colW - 4, ar = site.w && site.h ? site.w / site.h : 4 / 3
    let dw = w, dh = w / ar; if (dh > 40) { dh = 40; dw = 40 * ar }
    try { doc.addImage(site.data, 'JPEG', x, topY - 3, dw, dh) } catch { /* skip */ }
    doc.setFont('helvetica', 'normal').setFontSize(7).setTextColor(...C.grey); doc.text(`Photo ${site.n}`, x, topY - 3 + dh + 3.5)
    yy = Math.max(yy, topY - 3 + dh + 8)
  }
  y = yy + 2

  y = h1(doc, '1. Inspection / Property Assessment', y)

  // 1.1
  y = h2(doc, '1.1 General information', y)
  if (report.work_title) y = para(doc, report.work_title, y, { bold: true, size: 10.5, color: C.black })
  y = para(doc, report.work_description, y)
  if (report.damage_and_recommendations) { y = para(doc, 'Water damage and recommendations', y, { bold: true, color: C.black }); y = para(doc, report.damage_and_recommendations, y) }
  if (report.limitations) { y = para(doc, 'Limitations and further works', y, { bold: true, color: C.black }); y = para(doc, report.limitations, y) }
  if ((report.methods || []).length) y = para(doc, `Detection methods: ${report.methods.map((k) => L.methods[k] || k).join(', ')}`, y, { size: 8.5, color: C.grey })
  y = photoGrid(doc, by('works'), y, { startN: by('works')[0]?.n || 1 })

  // 1.2
  y = h2(doc, '1.2 Property assessment', y)
  for (const [k, q] of CHECKLIST) {
    y = ensure(doc, y, 7)
    doc.setFont('helvetica', 'normal').setFontSize(9.5).setTextColor(...C.mid); doc.text(q, M, y)
    doc.setFont('helvetica', 'bold').setTextColor(...C.black); doc.text(tick(report.checklist?.[k]), PW - M, y, { align: 'right' })
    doc.setDrawColor(...C.line).setLineWidth(0.2); doc.line(M, y + 2, PW - M, y + 2)
    y += 6.5
  }
  y = photoGrid(doc, by('assessment'), y + 1, { startN: by('assessment')[0]?.n || 1 })

  // 1.3
  y = h2(doc, '1.3 Origin and causes of leak', y)
  y = box(doc, division, y, (d, yb, probe) => {
    let yy2 = yb
    if (report.leak_found === 'yes') {
      const cells = [{ k: 'Location', v: report.location || '-' }, { k: 'System', v: L.system[report.system] || '-' }, { k: 'Cause of leak', v: report.cause === 'other' ? `Other - ${report.cause_other || ''}` : (L.cause[report.cause] || '-') }]
      const cw = (CW - 8) / 3
      cells.forEach(({ k, v }, j) => {
        const x = M + 4 + j * cw
        if (!probe) { label(d, k, x, yy2); d.setFont('helvetica', 'normal').setFontSize(9.5).setTextColor(...C.black); d.text(d.splitTextToSize(String(v), cw - 4), x, yy2 + 4.5) }
      })
      const tallest = Math.max(...cells.map(({ v }) => d.splitTextToSize(String(v), cw - 4).length))
      yy2 += 5 + tallest * 4 + 2
    } else {
      if (!probe) { d.setFont('helvetica', 'bold').setFontSize(10).setTextColor(...C.black); d.text('No leak located on this visit', M + 4, yy2) }
      yy2 += 5
      if (report.location) { const lines = d.splitTextToSize(report.location, CW - 8); if (!probe) { d.setFont('helvetica', 'normal').setFontSize(9.5).setTextColor(...C.mid); d.text(lines, M + 4, yy2 + 1) } yy2 += lines.length * 4 + 2 }
    }
    return yy2
  })
  y = photoGrid(doc, by('origin'), y, { startN: by('origin')[0]?.n || 1 })

  // 1.4
  y = h2(doc, '1.4 Repairs & remediation', y)
  y = kvGrid(doc, [{ k: 'Repair works completed', v: tick(report.repair_completed) }, { k: 'Is any drying required?', v: tick(report.drying_required) }, { k: 'Estimated time to complete remedial works', v: report.remedial_estimate || '-' }], y, 3)
  if (report.remedial_required) { y = h2(doc, 'Remedial works required', y); y = para(doc, report.remedial_required, y) }
  y = photoGrid(doc, by('repairs'), y, { startN: by('repairs')[0]?.n || 1 })

  // 1.5
  y = h2(doc, '1.5 Sign-off', y)
  y = ensure(doc, y, 30)
  label(doc, 'On-site engineer', M, y)
  if (signature) { try { doc.addImage(signature.data, 'PNG', M, y + 2, 45, 16) } catch { /* skip */ } }
  else { doc.setDrawColor(...C.grey).setLineWidth(0.3); doc.line(M, y + 17, M + 50, y + 17) }
  doc.setFont('helvetica', 'bold').setFontSize(9.5).setTextColor(...C.black); doc.text(engineer || '-', M, y + 22)
  doc.setFont('helvetica', 'normal').setFontSize(8).setTextColor(...C.grey); doc.text(dateTime(report.signed_at || report.submitted_at), M, y + 26)
  y += 32

  // 2. Media summary
  if (ordered.length) {
    doc.addPage(); y = M + 4
    y = h1(doc, '2. Media summary', y)
    y = photoGrid(doc, ordered, y, { cols: 2, gap: 4 })
  }

  finalizeFooter(doc, division)
  return doc
}
