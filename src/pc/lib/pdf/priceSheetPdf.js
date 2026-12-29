import { jsPDF } from 'jspdf'
import autoTable from 'jspdf-autotable'
import { C, M, PW, CW, drawHeader, finalizeFooter } from './pdfCommon.js'
import { sheetPrice, gbpInc, unitShort } from '../pricelist.js'

// The surveyors' price sheet, printed from the app so paper and app never drift.
// internal=true adds the LOWEST columns (never give that version to a customer).
export function generatePriceSheetPdf({ items, categories, costs = {}, internal = false }) {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' })
  let y = drawHeader(doc, { title: 'PRICE SHEET', details: [internal ? 'OFFICE COPY - shows lowest prices' : 'Surveyor copy', `Printed ${new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}`] })
  doc.setDrawColor(...C.black).setLineWidth(0.3).rect(M, y - 4, CW, internal ? 34 : 30)
  doc.setFont('helvetica', 'bold').setFontSize(10).setTextColor(...C.black); doc.text('How to read it', M + 3, y + 1)
  doc.setFont('helvetica', 'normal').setFontSize(8.5)
  const how = ['1. Every price here includes VAT. It is the price you say to the customer.', '2. PRICE is what the job costs. COVERS tells you how much work that price includes.', '3. If the job is bigger than that, add EACH EXTRA for every metre, m² or room over.',
    internal ? '4. The grey columns are the lowest you can go. Never show them. Call Lewis before going under.' : '4. Prices marked no discount are fixed. Anything marked Call office is priced by the office.',
    'Example: rising damp on 11 metres of wall. Price £3,444 covers 8 metres. 3 extra metres at £418.80 = £1,256.40. Quote £4,700.40.']
  how.forEach((t, i) => doc.text(t, M + 3, y + 6 + i * 4.3))
  y += (internal ? 34 : 30) + 2
  const head = internal ? [['JOB', 'PRICE inc VAT', 'COVERS', 'EACH EXTRA inc VAT', 'LOWEST PRICE', 'LOWEST EACH EXTRA']] : [['JOB', 'PRICE inc VAT', 'COVERS', 'EACH EXTRA inc VAT']]
  const body = []
  for (const c of categories.filter((c) => c.active !== false)) {
    const rows = items.filter((i) => i.category === c.slug && i.active !== false)
    if (!rows.length) continue
    body.push([{ content: c.name.toUpperCase(), colSpan: head[0].length, styles: { fillColor: C.black, textColor: C.white, fontStyle: 'bold' } }])
    for (const it of rows) {
      const sp = sheetPrice(it); const fl = costs[it.id] || {}
      const name = it.sheet_note ? `${it.description}\n${it.sheet_note}` : it.description
      const price = it.unit_price == null ? sp.price : it.covers_qty != null || it.unit === 'fixed' ? sp.price : `${gbpInc(it.unit_price, it.vat_rate)} per ${unitShort(it.unit)}`
      const covers = it.unit_price == null ? '' : it.covers_qty != null ? sp.covers : it.unit === 'fixed' ? 'Fixed price' : it.min_charge ? `min ${gbpInc(it.min_charge, it.vat_rate)}` : 'Add-on, no minimum'
      const row = [name, price, covers, sp.extra]
      if (internal) {
        const nd = it.notes === 'No discount'
        row.push(nd ? 'No discount' : fl.floor_price != null ? (it.covers_qty != null || it.unit === 'fixed' ? gbpInc(fl.floor_price, it.vat_rate) : `${gbpInc(fl.floor_price, it.vat_rate)} per ${unitShort(it.unit)}`) : '')
        row.push(nd && it.covers_qty != null ? 'No discount' : fl.floor_extra != null ? `${gbpInc(fl.floor_extra, it.vat_rate)} per ${unitShort(it.unit)}` : '')
      }
      body.push(row)
    }
  }
  autoTable(doc, {
    startY: y, margin: { left: M, right: M }, head, body,
    styles: { fontSize: 8, cellPadding: 1.8, textColor: [20, 20, 20], lineColor: C.line, lineWidth: 0.1, valign: 'middle' },
    headStyles: { fillColor: [40, 40, 40], textColor: C.white, fontStyle: 'bold', fontSize: 7.5 },
    columnStyles: internal ? { 0: { cellWidth: 56 }, 1: { cellWidth: 24, fontStyle: 'bold' }, 2: { cellWidth: 24 }, 3: { cellWidth: 26 }, 4: { cellWidth: 20, fillColor: [238, 238, 238] }, 5: { cellWidth: 20, fillColor: [238, 238, 238] } }
      : { 0: { cellWidth: 86 }, 1: { cellWidth: 28, fontStyle: 'bold' }, 2: { cellWidth: 28 }, 3: { cellWidth: 28 } },
    didParseCell: (d) => { if (d.section === 'body' && d.column.index === 0 && typeof d.cell.raw === 'string' && d.cell.raw.includes('\n')) { const [a, b] = d.cell.raw.split('\n'); d.cell.text = [a, b]; d.cell.styles.fontSize = 8 } },
  })
  finalizeFooter(doc)
  return doc
}
