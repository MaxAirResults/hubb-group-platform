import { jsPDF } from 'jspdf'
import autoTable from 'jspdf-autotable'
import { C, M, PW, PH, CW, drawHeader, finalizeFooter } from './pdfCommon.js'

// HUBB standard Guarantee Terms & Conditions (v1.0) as a branded PDF.
// One document for all guarantees. DRAFT until the IBG provider is inserted in
// Section 3 and it's had a solicitor review.
const TERMS_VERSION = '1.0'

export function generateGuaranteeTermsPdf() {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' })
  let y = drawHeader(doc, {
    title: 'Guarantee Terms & Conditions',
    details: [`Version ${TERMS_VERSION}`, 'Company No. 17244797'],
  })

  const ensure = (need) => {
    if (y + need > PH - 20) { doc.addPage(); y = 20 }
  }
  const para = (text, opts = {}) => {
    doc.setFont('helvetica', opts.bold ? 'bold' : 'normal').setFontSize(opts.size || 9.5).setTextColor(...(opts.color || C.black))
    const lines = doc.splitTextToSize(text, opts.width || CW)
    ensure(lines.length * 4.6 + 2)
    doc.text(lines, opts.x || M, y)
    y += lines.length * 4.6 + (opts.gap ?? 3)
  }
  const heading = (text) => {
    ensure(12)
    y += 2
    doc.setFont('helvetica', 'bold').setFontSize(11.5).setTextColor(...C.black)
    doc.text(text, M, y)
    y += 6
  }
  const bullet = (text) => {
    doc.setFont('helvetica', 'normal').setFontSize(9.5).setTextColor(...C.black)
    const lines = doc.splitTextToSize(text, CW - 5)
    ensure(lines.length * 4.6 + 1)
    doc.text('•', M, y)
    doc.text(lines, M + 5, y)
    y += lines.length * 4.6 + 1.5
  }

  para('Thank you for choosing HUBB Group Property Care. We are proud of the work we carry out and we stand behind it. This guarantee gives you long-term peace of mind: it confirms exactly what we have protected, for how long, and how we will put things right in the unlikely event that our damp-proofing works do not perform as they should.')
  para('Please keep this document safe with your Guarantee Certificate. Read together, the Certificate and these Terms & Conditions form your guarantee.')

  heading('1. Your guarantee')
  para('We guarantee the damp-proofing works listed on your Guarantee Certificate against failure of those works to control the damp defect they were designed to treat, for the guarantee period shown on your Certificate.')
  para('Your guarantee period begins on the Commencement Date shown on your Certificate — the later of the date the works were practically completed and the date we received payment in full.')

  heading('2. Our standard guarantee periods')
  para('The period that applies to your works is stated on your Certificate. Our standard periods are:')
  autoTable(doc, {
    startY: y,
    margin: { left: M, right: M },
    head: [['Damp-proofing work', 'Standard guarantee period']],
    body: [
      ['Chemical damp-proof course (DPC)', '20 years'],
      ['Waterproof render / tanking', '20 years'],
      ['Structural (below-ground) waterproofing', '10 years'],
      ['Replastering (decorative finish)', '12 months'],
      ['Non damp-proofing works (repointing, brickwork, rainwater goods, making good)', '12 months workmanship'],
    ],
    styles: { fontSize: 9, cellPadding: 2, lineColor: C.line, lineWidth: 0.1 },
    headStyles: { fillColor: C.yellow, textColor: C.black, fontStyle: 'bold' },
    alternateRowStyles: { fillColor: C.lightRow },
    columnStyles: { 1: { cellWidth: 45 } },
  })
  y = doc.lastAutoTable.finalY + 5

  heading('3. Insurance-Backed Guarantee (optional)')
  para('This section applies only if you have chosen to take out an optional Insurance-Backed Guarantee (IBG) with us. If you have not taken an IBG, this section does not apply — and your HUBB guarantee set out in these Terms still applies to you in full.')
  para('For added peace of mind, we offer an optional Insurance-Backed Guarantee. Where you have purchased one, it means that in the unlikely event that HUBB Group Property Care Ltd ceases to trade, the remaining term of your guarantee will be honoured by the insurer, subject to the IBG policy terms. Full details of the insurer and your policy are provided with your separate Insurance-Backed Guarantee documentation.')

  heading('4. What is not covered')
  para('This guarantee covers the specific damp-proofing works on your Certificate. It does not cover:')
  ;[
    'Any damp, moisture or mould arising from a cause other than the defect our works were designed to treat — including penetrating damp from external defects, roof, gutter, plumbing or appliance leaks, defective seals, flooding, raised external ground levels or bridging of the damp-proof course occurring after our works, and structural movement or subsidence.',
    'Condensation, and any mould, staining or damage resulting from condensation, where caused by inadequate heating, ventilation or occupancy conditions.',
    'Any area, wall or surface not listed on your Certificate, and any works other than the damp-proofing works specified. Non damp-proofing works (repointing, brickwork, rainwater goods, plastering finish and making good) carry our standard 12-month workmanship warranty only.',
    'Decorative finishes and redecoration, salt or moisture staining during the natural drying-out period, and minor shrinkage cracking of new plaster.',
    'Damage or failure caused by alteration, repair, interference with or covering of the treated areas by anyone other than HUBB; by failure to keep the property in good repair, adequately heated and ventilated; or by failure to follow the aftercare advice we provided.',
    'Any works you were advised to carry out but chose not to proceed with, and any pre-existing defect or damage not caused by our works.',
    'Indirect or consequential loss of any kind — including damage to decorations, floor coverings, furnishings, belongings or loss of use — excluded to the fullest extent permitted by law.',
    'Damp or damage arising from circumstances beyond our reasonable control.',
  ].forEach(bullet)

  heading('5. Your responsibilities')
  para('To keep this guarantee valid, you agree to:')
  ;[
    'Pay in full — the guarantee takes effect only once payment for the works has been received in full.',
    'Keep the property in good repair, adequately heated and ventilated, with external elements (roof, gutters, pointing and ground levels) maintained in good order.',
    'Not alter, repair, cover or interfere with the treated areas, and not allow others to do so.',
    'Follow any drying-out, decoration and aftercare advice we give you.',
    'Report any suspected defect to us promptly and in writing, quoting your Certificate number, and allow us reasonable access to inspect before instructing any third party. Instructing third-party works on the affected area before we have inspected may invalidate the guarantee for that area.',
  ].forEach(bullet)

  heading('6. How to make a claim')
  para('If you believe our damp-proofing works have not performed as they should:')
  ;[
    'Contact us in writing — propertycare@hubbgroupltd.co.uk or at the registered office above — as soon as you become aware of the issue, quoting your Certificate number.',
    'We will arrange to inspect within a reasonable period at no cost to you.',
    'Where we accept a valid claim, our sole obligation — and your exclusive remedy — is to re-carry out the affected damp-proofing works, at our own cost, so that they perform as originally intended. We will make good the treated area to a plaster finish ready for redecoration; redecoration itself remains your responsibility.',
  ].forEach(bullet)

  heading('7. Limitation of liability')
  para('Our total liability under this guarantee is limited to the reasonable cost of re-carrying out the affected damp-proofing works, and in any event will not exceed the price paid for the works covered by your Certificate. We are not liable for any indirect or consequential loss. Nothing in this guarantee limits or excludes any liability that cannot lawfully be limited or excluded, including for death or personal injury caused by our negligence, or for fraud.')

  heading('8. Transferring your guarantee')
  para('This guarantee may be transferred to a new legal owner of the property for the remainder of its term. To transfer it, the new owner should notify us in writing within 30 days of completion of the sale, quoting the Certificate number (an administration fee may apply). Where an Insurance-Backed Guarantee is in place, transfer is also subject to the IBG policy terms.')

  heading('9. General')
  para('This guarantee is issued by HUBB Group Property Care Ltd and relates only to the works described on your Certificate. These Terms, together with your Certificate, form the entire guarantee.')
  para('This guarantee is provided in addition to, and does not affect, your statutory rights as a consumer under the Consumer Rights Act 2015 and other applicable law.')
  para('These Terms are governed by the law of England and Wales and are subject to the exclusive jurisdiction of its courts.')

  finalizeFooter(doc)
  return doc
}
