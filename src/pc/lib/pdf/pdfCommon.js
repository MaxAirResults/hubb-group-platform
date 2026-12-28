// Shared PDF building blocks for the quote + survey report (jsPDF, A4, mm).
import { formatGBP } from '../money.js'
import { HUBB_LOGO, HUBB_LOGO_ASPECT } from './logo.js'

export const C = {
  yellow: [245, 197, 24],
  black: [0, 0, 0],
  white: [255, 255, 255],
  grey: [110, 110, 110],
  lightRow: [248, 248, 248],
  line: [228, 228, 228],
}

export const M = 20 // page margin (mm)
export const PW = 210 // A4 width
export const PH = 297 // A4 height
export const CW = PW - M * 2 // content width = 170

export const COMPANY = {
  name: 'HUBB Group Property Care',
  address: [
    'Suite 1, The Dressing Barn, Gowers Farm,',
    'Tumblers Green, CM77 8AZ',
    'Tel: 01206 615212',
    'propertycare@hubbgroupltd.co.uk',
  ],
  footer: 'HUBB Group Property Care Ltd   |   Registered in England & Wales',
}

export function fmtDate(d) {
  if (!d) return '—'
  const date = typeof d === 'string' ? new Date(d) : d
  if (Number.isNaN(date.getTime())) return '—'
  return date.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  })
}

export { formatGBP }

// Draws the branded header (page 1). Returns the y to continue from.
export function drawHeader(doc, { title, details = [] }) {
  // Left — HUBB Group logo + address
  const logoH = 15
  const logoW = logoH * HUBB_LOGO_ASPECT
  doc.addImage(HUBB_LOGO, 'PNG', M, 11, logoW, logoH)
  doc.setFont('helvetica', 'normal').setFontSize(8.5).setTextColor(...C.grey)
  COMPANY.address.forEach((l, i) => doc.text(l, M, 31 + i * 4.2))

  // Right — document title (auto-shrink so it never collides with the logo)
  doc.setFont('helvetica', 'bold').setTextColor(...C.black)
  const titleSpace = PW - M - (M + logoW) - 8
  let titleSize = 18
  doc.setFontSize(titleSize)
  while (titleSize > 11 && doc.getTextWidth(title) > titleSpace) {
    titleSize -= 0.5
    doc.setFontSize(titleSize)
  }
  doc.text(title, PW - M, 18, { align: 'right' })
  doc.setFont('helvetica', 'normal').setFontSize(9.5).setTextColor(...C.grey)
  details.forEach((l, i) => doc.text(l, PW - M, 25 + i * 4.6, { align: 'right' }))

  // Yellow rule
  doc.setDrawColor(...C.yellow).setLineWidth(0.7)
  doc.line(M, 47, PW - M, 47)
  return 56
}

// Section heading with consistent styling. Returns y after the heading.
export function sectionHeading(doc, text, y) {
  doc.setFont('helvetica', 'bold').setFontSize(12).setTextColor(...C.black)
  doc.text(text, M, y)
  return y + 7
}

// Draws the footer rule on every page. (Company line removed per request.)
export function finalizeFooter(doc) {
  const pages = doc.getNumberOfPages()
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i)
    doc.setDrawColor(...C.yellow).setLineWidth(0.7)
    doc.line(M, PH - 16, PW - M, PH - 16)
  }
}
