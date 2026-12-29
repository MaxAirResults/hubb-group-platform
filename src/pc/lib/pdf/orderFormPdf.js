import { jsPDF } from 'jspdf'
import autoTable from 'jspdf-autotable'
import { C, M, PW, PH, CW, fmtDate, formatGBP, drawHeader, finalizeFooter } from './pdfCommon.js'
import { lineTotalPence, fromPence, unitShort } from '../pricelist.js'

const tick = (on) => (on ? '[x] ' : '[ ] ')
const GUAR = [['10yr', '10 year'], ['20yr', '20 year'], ['ibg', 'Insurance backed']]
const DEP = [['card', 'Card'], ['bank', 'Bank transfer'], ['cheque', 'Cheque'], ['cash', 'Cash']]
const CUST = [['homeowner', 'Homeowner'], ['landlord', 'Landlord'], ['other', 'Other']]

// The Order Form, as on the paper pad: works ordered, price, deposit, guarantee,
// the 14-day right to cancel, signatures; page 2 is the customer information
// and key terms printed on the back of the paper copy.
export function generateOrderFormPdf({ job, quote, lines, order, surveyorName, totals }) {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' })
  let y = drawHeader(doc, { title: 'ORDER FORM', details: [order.order_number, `Date: ${fmtDate(order.signed_at || new Date())}`, `Quote: ${quote.quote_number}`] })
  doc.setFillColor(...C.yellow); doc.rect(M, y - 4, CW, 7, 'F')
  doc.setFont('helvetica', 'bold').setFontSize(8).setTextColor(...C.black)
  doc.text('Fixed prices, no hidden extras   ·   Guarantees of up to 20 years   ·   14 day cooling off period   ·   Local, accredited specialists', PW / 2, y + 0.8, { align: 'center' })
  y += 9
  const bar = (t) => { if (y > 262) { doc.addPage(); y = 20 } doc.setFillColor(...C.black); doc.rect(M, y, CW, 6, 'F'); doc.setFont('helvetica', 'bold').setFontSize(9).setTextColor(...C.white); doc.text(t.toUpperCase(), M + 2, y + 4.2); y += 9 }
  const line = (t, size = 9) => { doc.setFont('helvetica', 'normal').setFontSize(size).setTextColor(...C.black); const w = doc.splitTextToSize(t, CW); doc.text(w, M, y); y += w.length * (size * 0.48) + 1.5 }

  bar('Work to be completed by. Your contract is with the company below.')
  line('[x] HUBB Group Property Care Ltd - damp, mould, ventilation, insulation and timber. Company No. 17244797. VAT No. GB 523 3279 05')
  bar('Customer details')
  line(`${job.customer_name}    ${job.customer_phone || ''}    ${job.customer_email || ''}`)
  line(`${job.property_address}, ${job.property_postcode}${order.works_address ? `    Address of the works: ${order.works_address}` : ''}`)
  line(`I am the: ${CUST.map(([k, l]) => tick(order.customer_type === k) + l).join('   ')}`)

  bar('Works ordered')
  autoTable(doc, {
    startY: y, margin: { left: M, right: M },
    head: [['Description of works', 'Room or area', 'Price ex VAT']],
    body: lines.map((l) => [[l.description, l.specification, l.note].filter(Boolean).join(' - ') + (Number(l.quantity) !== 1 ? ` (${Number(l.quantity)} ${unitShort(l.unit)})` : ''), l.location || '', formatGBP(fromPence(lineTotalPence(l)))]),
    styles: { fontSize: 8.5, cellPadding: 2, textColor: [20, 20, 20], lineColor: C.line, lineWidth: 0.1 },
    headStyles: { fillColor: [235, 235, 235], textColor: C.black, fontStyle: 'bold' },
    columnStyles: { 0: { cellWidth: 104 }, 1: { cellWidth: 36 }, 2: { cellWidth: 30, halign: 'right' } },
  })
  y = doc.lastAutoTable.finalY + 5

  // Job details (left) and the money box (right)
  const top = y
  const leftW = 100
  doc.setFillColor(...C.black); doc.rect(M, y, leftW, 6, 'F'); doc.setFont('helvetica', 'bold').setFontSize(9).setTextColor(...C.white); doc.text('JOB DETAILS', M + 2, y + 4.2)
  y += 9
  const small = (t) => { doc.setFont('helvetica', 'normal').setFontSize(8.5).setTextColor(...C.black); const w = doc.splitTextToSize(t, leftW - 2); doc.text(w, M, y); y += w.length * 4.2 + 1 }
  small(`Surveyor: ${surveyorName || '-'}    Survey date: ${fmtDate(job.survey_date)}`)
  small(`Estimated start: ${order.est_start ? fmtDate(order.est_start) : 'to be agreed'}    Estimated days: ${order.est_days || '-'}`)
  small(`Guarantee: ${GUAR.map(([k, l]) => tick((order.guarantee || []).includes(k)) + l).join('  ')}`)
  small(`Deposit paid by: ${DEP.map(([k, l]) => tick(order.deposit_method === k) + l).join('  ')}`)
  if (order.notes) small(`Notes: ${order.notes}`)
  small('Cheques are payable to HUBB Group Property Care Ltd.')
  const leftEnd = y

  const bx = M + leftW + 6, bw = CW - leftW - 6
  let by = top
  const row = (l, v, bold) => { doc.setFillColor(bold ? 245 : 240, bold ? 197 : 240, bold ? 24 : 240); doc.rect(bx, by, bw, 7, 'F'); doc.setFont('helvetica', bold ? 'bold' : 'normal').setFontSize(bold ? 10 : 9).setTextColor(...C.black); doc.text(l, bx + 2, by + 4.8); doc.text(v, bx + bw - 2, by + 4.8, { align: 'right' }); by += 7.5 }
  row('Price ex VAT', formatGBP(fromPence(totals.subtotal)))
  if (totals.discount) row('Discount', '-' + formatGBP(fromPence(totals.discount)))
  row('VAT', formatGBP(fromPence(totals.vat)))
  row('TOTAL TO PAY', formatGBP(fromPence(totals.total)), true)
  row('Deposit paid today', formatGBP(Number(order.deposit_paid) || 0))
  row('Balance on completion', formatGBP(fromPence(totals.total) - (Number(order.deposit_paid) || 0)))
  if (order.discount_reason) { doc.setFont('helvetica', 'normal').setFontSize(7.5).setTextColor(...C.grey); doc.text(`Discount reason: ${order.discount_reason}`, bx, by + 3) ; by += 5 }
  y = Math.max(leftEnd, by) + 4

  bar('Your right to cancel')
  line('You have the right to cancel this order within 14 days of signing it, without giving any reason. The Notice of Right to Cancel and a cancellation form are on the next page. Any deposit is refunded in full if you cancel within the 14 days and work has not started.', 8.5)
  line(`${tick(order.start_early)} Request to start within 14 days. I ask you to start the works before the 14 day cancellation period ends. I understand that if I then cancel, I must pay for the work carried out up to that point, and that I lose my right to cancel once the works are fully completed.${order.start_early_signed_at ? `  Signed ${fmtDate(order.start_early_signed_at)}.` : ''}`, 8.5)

  bar('Agreement')
  line('I confirm the details above are correct and I agree to this order and to the terms on the next page. I confirm I have been given the Notice of Right to Cancel and the cancellation form.', 8.5)
  if (y > 240) { doc.addPage(); y = 20 }
  const sigW = 60, sigH = 16
  if (order.customer_signature) { try { doc.addImage(order.customer_signature, 'PNG', M, y, sigW, sigH) } catch { /* skip */ } }
  if (order.surveyor_signature) { try { doc.addImage(order.surveyor_signature, 'PNG', PW - M - sigW, y, sigW, sigH) } catch { /* skip */ } }
  y += sigH + 1
  doc.setDrawColor(...C.line).line(M, y, M + sigW, y); doc.line(PW - M - sigW, y, PW - M, y)
  doc.setFont('helvetica', 'normal').setFontSize(8).setTextColor(...C.grey)
  doc.text(`Customer signature - ${order.customer_print_name || job.customer_name}${order.signed_at ? `, ${fmtDate(order.signed_at)}` : ''}`, M, y + 4)
  doc.text(`Signed for HUBB Group - ${order.surveyor_print_name || surveyorName || ''}`, PW - M - sigW, y + 4)

  // ── Page 2: the back of the customer's copy ──────────────────────
  doc.addPage(); y = 18
  const h = (t) => { doc.setFont('helvetica', 'bold').setFontSize(12).setTextColor(...C.black); doc.text(t, M, y); y += 2; doc.setDrawColor(...C.black).setLineWidth(0.5).line(M, y, PW - M, y); y += 6 }
  const p = (t) => { doc.setFont('helvetica', 'normal').setFontSize(8.8).setTextColor(...C.black); const w = doc.splitTextToSize(t, CW); doc.text(w, M, y); y += w.length * 4.1 + 2.5 }
  doc.setFont('helvetica', 'bold').setFontSize(14).setTextColor(...C.black); doc.text('Information for the customer', M, y); y += 5
  doc.setFont('helvetica', 'normal').setFontSize(8.5).setTextColor(...C.grey); doc.text('Thank you for choosing HUBB Group. Please keep this page with your copy of the order form.', M, y); y += 8
  h('What happens next')
  const boxes = [['1  We call you.', 'Our office phones you the next working day to check you are happy and to agree a start date.'], ['2  We do the work.', 'Our own team carries out the works set out on the order, at the price agreed.'], ['3  You are covered.', 'Once the works are paid for, we send your guarantee certificate where one applies.']]
  const bwid = (CW - 8) / 3
  boxes.forEach(([t, b], i) => { const x = M + i * (bwid + 4); doc.setDrawColor(...C.black).setLineWidth(0.3).rect(x, y, bwid, 22); doc.setFont('helvetica', 'bold').setFontSize(8.5).setTextColor(...C.black); doc.text(t, x + 2, y + 5); doc.setFont('helvetica', 'normal').setFontSize(8); doc.text(doc.splitTextToSize(b, bwid - 4), x + 2, y + 10) })
  y += 28
  h('Notice of right to cancel')
  p('You have the right to cancel this contract within 14 days without giving any reason. The cancellation period will expire after 14 days from the day the contract was made, which is the date you signed the order form.')
  p('To exercise the right to cancel, you must inform us of your decision to cancel this contract by a clear statement, for example a letter sent by post or an email. Our details are: HUBB Group Property Care Ltd, Suite 1, The Dressing Barn, Gowers Farm, Tumblers Green, Braintree, Essex CM77 8AZ. Phone 01206 615 212. Email info@hubbgroupltd.co.uk. You may use the cancellation form below, but it is not obligatory.')
  p('To meet the cancellation deadline, it is sufficient for you to send your communication concerning your exercise of the right to cancel before the cancellation period has expired.')
  p('Effects of cancellation. If you cancel this contract, we will reimburse to you all payments received from you. We will make the reimbursement without undue delay, and not later than 14 days after the day on which we are informed about your decision to cancel this contract. We will make the reimbursement using the same means of payment as you used for the initial transaction, unless you have expressly agreed otherwise. In any event, you will not incur any fees as a result of the reimbursement.')
  p('If you requested us to begin the performance of services during the cancellation period, you shall pay us an amount which is in proportion to what has been performed until you have communicated to us your cancellation from this contract, in comparison with the full coverage of the contract.')
  doc.setDrawColor(...C.grey).setLineDashPattern([1.5, 1.5], 0).rect(M, y, CW, 40); doc.setLineDashPattern([], 0)
  doc.setFont('helvetica', 'bold').setFontSize(10).setTextColor(...C.black); doc.text('CANCELLATION FORM', M + 3, y + 6)
  doc.setFont('helvetica', 'normal').setFontSize(8.5)
  doc.text('Complete and return this form only if you wish to cancel the contract.', M + 3, y + 11)
  doc.text('To: HUBB Group Property Care Ltd, Suite 1, The Dressing Barn, Gowers Farm, Tumblers Green, Braintree, Essex CM77 8AZ. Email info@hubbgroupltd.co.uk', M + 3, y + 16)
  doc.text(`I hereby give notice that I cancel my contract for the supply of the following service:   Order No. ${order.order_number}   Ordered on ${fmtDate(order.signed_at || new Date())}`, M + 3, y + 21)
  doc.text(`Name of customer: ${job.customer_name}`, M + 3, y + 27)
  doc.text(`Address of customer: ${job.property_address}, ${job.property_postcode}`, M + 3, y + 32)
  doc.text('Signature of customer: ______________________________        Date: ______________', M + 3, y + 37)
  y += 46
  h('Key terms')
  const terms = [
    ['Who you are dealing with.', 'Your contract is with HUBB Group Property Care Ltd, the company named on the front of this form.'],
    ['Price.', 'The price is the total shown on the front and is taken from our fixed price book. It will not change unless you agree a change to the works in writing.'],
    ['Payment.', 'Any deposit and any discount are shown on the front. The balance is due when the works are completed. We accept card, bank transfer, cheque and cash.'],
    ['Extra or different work.', 'If we find something that changes the works needed, we will stop, explain it and agree any change in price with you in writing before going further.'],
    ['Dates.', 'Start dates and durations are estimates. We will tell you as soon as we can if they need to change.'],
    ['Access.', 'You agree to give us access to the property, water and electricity so we can carry out the works.'],
    ['Guarantee.', 'Where a guarantee is ticked on the front, the certificate is issued once the works are paid for in full. It covers the treated areas only and depends on the property being kept in reasonable repair.'],
    ['Your legal rights.', 'Nothing in these terms affects your statutory rights. We must carry out the works with reasonable care and skill.'],
    ['Complaints.', 'Tell us straight away if you are unhappy. Phone 01206 615 212 or email info@hubbgroupltd.co.uk and we will respond within 5 working days.'],
  ]
  terms.forEach(([t, b], i) => { if (y > PH - 24) { doc.addPage(); y = 20 } doc.setFont('helvetica', 'bold').setFontSize(8.5).setTextColor(...C.black); doc.text(`${i + 1}. ${t}`, M, y); const tw = doc.getTextWidth(`${i + 1}. ${t} `); doc.setFont('helvetica', 'normal'); const w = doc.splitTextToSize(b, CW - tw); doc.text(w[0], M + tw, y); if (w.length > 1) { const rest = doc.splitTextToSize(w.slice(1).join(' '), CW); doc.text(rest, M, y + 4.1); y += rest.length * 4.1 } y += 5.5 })
  finalizeFooter(doc)
  return doc
}
