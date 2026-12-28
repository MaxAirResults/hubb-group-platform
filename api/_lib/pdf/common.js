// Shared PDF building blocks (jsPDF, A4, mm). Ported from
// hubb-survey-platform/src/lib/pdf/pdfCommon.js and made per-division: the
// header and footer come from the division's company details.
import { jsPDF } from 'jspdf'
import { HUBB_LOGO, HUBB_LOGO_ASPECT } from './logo.js'

export const C = { yellow: [245, 197, 24], black: [0, 0, 0], white: [255, 255, 255], grey: [110, 110, 110], mid: [60, 60, 60], lightRow: [248, 248, 248], line: [228, 228, 228] }
export const M = 18, PW = 210, PH = 297, CW = PW - M * 2
export const BOTTOM = PH - 22

export const hex = (h) => { const m = String(h || '#f5c518').replace('#', ''); return [0, 2, 4].map((i) => parseInt(m.slice(i, i + 2), 16)) }
export const gbp = (n) => new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' }).format(Number(n) || 0)
export const longDate = (iso) => iso ? new Date(iso.length === 10 ? `${iso}T00:00:00` : iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }) : '-'
export const dateTime = (iso) => iso ? new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/London' }) : '-'

export function newDoc() {
  return new jsPDF({ unit: 'mm', format: 'a4', compress: true })
}

// Branded header on page 1: logo + division line on the left, company details
// right, document title under, accent rule. Returns y to continue from.
export function drawHeader(doc, division, { title, subtitle, details = [] }) {
  const accent = hex(division.accent)
  const logoH = 13, logoW = logoH * HUBB_LOGO_ASPECT
  doc.addImage(HUBB_LOGO, 'PNG', M, 12, logoW, logoH)
  doc.setFont('helvetica', 'bold').setFontSize(7.5).setTextColor(...accent)
  doc.text(String(division.name || '').toUpperCase(), M, 29, { charSpace: 1 })
  const co = division.company || {}
  const right = [division.legal_entity, co.address, [co.phone, co.email].filter(Boolean).join('  ·  '), co.website].filter(Boolean)
  doc.setFont('helvetica', 'normal').setFontSize(8.5).setTextColor(...C.grey)
  right.forEach((l, i) => doc.text(String(l), PW - M, 14 + i * 4.2, { align: 'right' }))
  doc.setDrawColor(...accent).setLineWidth(0.8); doc.line(M, 34, PW - M, 34)
  doc.setFont('helvetica', 'bold').setFontSize(18).setTextColor(...C.black); doc.text(title, M, 44)
  let y = 49
  if (subtitle) { doc.setFont('helvetica', 'normal').setFontSize(9.5).setTextColor(...C.grey); doc.text(subtitle, M, y); y += 5 }
  details.forEach((l) => { doc.setFont('helvetica', 'normal').setFontSize(9.5).setTextColor(...C.grey); doc.text(l, M, y); y += 4.6 })
  return y + 4
}

export function finalizeFooter(doc, division) {
  const pages = doc.getNumberOfPages()
  const co = division.company || {}
  const bits = [division.legal_entity, co.company_no && co.company_no !== 'TBC' ? `Company no. ${co.company_no}` : null, co.vat_no && co.vat_no !== 'TBC' ? `VAT no. ${co.vat_no}` : null].filter(Boolean).join('   |   ')
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i)
    doc.setDrawColor(...hex(division.accent)).setLineWidth(0.6); doc.line(M, PH - 15, PW - M, PH - 15)
    doc.setFont('helvetica', 'normal').setFontSize(7.5).setTextColor(...C.grey)
    doc.text(bits, M, PH - 10)
    doc.text(`Page ${i} of ${pages}`, PW - M, PH - 10, { align: 'right' })
  }
}

// Start a new page if `need` mm won't fit. Returns the (possibly reset) y.
export function ensure(doc, y, need) {
  if (y + need <= BOTTOM) return y
  doc.addPage(); return M + 4
}

export function h1(doc, text, y) {
  y = ensure(doc, y, 14)
  doc.setFont('helvetica', 'bold').setFontSize(13).setTextColor(...C.black); doc.text(text, M, y)
  doc.setDrawColor(...C.line).setLineWidth(0.3); doc.line(M, y + 2, PW - M, y + 2)
  return y + 9
}
export function h2(doc, text, y) {
  y = ensure(doc, y, 10)
  doc.setFont('helvetica', 'bold').setFontSize(8).setTextColor(...C.grey); doc.text(text.toUpperCase(), M, y, { charSpace: 0.6 })
  return y + 5.5
}
export function label(doc, text, x, y) {
  doc.setFont('helvetica', 'bold').setFontSize(7).setTextColor(...C.grey); doc.text(text.toUpperCase(), x, y, { charSpace: 0.4 })
}

// Wrapped paragraph. Returns y after it.
export function para(doc, text, y, { size = 9.5, color = C.mid, bold = false, width = CW, x = M } = {}) {
  if (!text) return y
  doc.setFont('helvetica', bold ? 'bold' : 'normal').setFontSize(size).setTextColor(...color)
  const lineH = size * 0.42
  for (const block of String(text).split(/\n{2,}/)) {
    const lines = doc.splitTextToSize(block.replace(/\n/g, ' '), width)
    for (const ln of lines) { y = ensure(doc, y, lineH + 1); doc.text(ln, x, y); y += lineH }
    y += lineH * 0.6
  }
  return y
}

// Key/value cells in columns. items = [{k, v}]. Returns y after.
export function kvGrid(doc, items, y, cols = 3) {
  const colW = CW / cols
  let row = 0
  for (let i = 0; i < items.length; i += cols) {
    const slice = items.slice(i, i + cols)
    const heights = slice.map(({ v }) => doc.splitTextToSize(String(v ?? '-'), colW - 4).length)
    const rowH = 5 + Math.max(...heights) * 4 + 2
    y = ensure(doc, y, rowH)
    slice.forEach(({ k, v }, j) => {
      const x = M + j * colW
      label(doc, k, x, y)
      doc.setFont('helvetica', 'normal').setFontSize(9.5).setTextColor(...C.black)
      doc.text(doc.splitTextToSize(String(v ?? '-'), colW - 4), x, y + 4.5)
    })
    y += rowH; row++
  }
  return y + 1
}

// Boxed highlight (the findings). Returns y after.
export function box(doc, division, y, draw) {
  const startY = y
  // draw once to measure, then rewind and draw the frame first
  const probe = draw(doc, y + 5, true)
  const h = probe - y + 3
  y = ensure(doc, y, h)
  doc.setDrawColor(...hex(division.accent)).setLineWidth(0.8); doc.roundedRect(M, y, CW, h, 2, 2)
  draw(doc, y + 5, false)
  return y + h + 4
}

// Photo grid: photos = [{data (base64 dataUrl), w, h, caption}]. Returns y after.
export function photoGrid(doc, photos, y, { cols = 3, gap = 3, numbered = true, startN = 1 } = {}) {
  if (!photos.length) return y
  const w = (CW - gap * (cols - 1)) / cols
  const cellH = w * 0.75
  let n = startN
  for (let i = 0; i < photos.length; i += cols) {
    y = ensure(doc, y, cellH + 7)
    photos.slice(i, i + cols).forEach((p, j) => {
      const x = M + j * (w + gap)
      // fit inside the cell, keeping aspect
      const ar = p.w && p.h ? p.w / p.h : 4 / 3
      let dw = w, dh = w / ar
      if (dh > cellH) { dh = cellH; dw = cellH * ar }
      try { doc.addImage(p.data, p.data.startsWith('data:image/png') ? 'PNG' : 'JPEG', x + (w - dw) / 2, y + (cellH - dh) / 2, dw, dh) } catch { /* skip bad image */ }
      doc.setFont('helvetica', 'normal').setFontSize(7).setTextColor(...C.grey)
      doc.text(`${numbered ? `Photo ${n}` : ''}${p.caption ? ` - ${p.caption}` : ''}`.trim(), x, y + cellH + 3.5)
      n++
    })
    y += cellH + 7
  }
  return y + 2
}

// JPEG/PNG pixel size from the bytes, for aspect-correct placement.
export function imageSize(buf) {
  if (buf[0] === 0x89 && buf[1] === 0x50) return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) }
  let i = 2
  while (i < buf.length) {
    if (buf[i] !== 0xff) { i++; continue }
    const marker = buf[i + 1]
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return { h: buf.readUInt16BE(i + 5), w: buf.readUInt16BE(i + 7) }
    const len = buf.readUInt16BE(i + 2); i += 2 + len
  }
  return { w: 4, h: 3 }
}
