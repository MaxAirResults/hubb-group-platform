// Email templates for the office compose box. Each returns { subject, body,
// attach }. Body is plain text (editable in the compose box); the send endpoint
// turns line breaks into HTML and appends the HUBB signature automatically, so
// the body ends at "Kind regards," with no contact block or sign-off images.
// Wording is deliberately formal. No em dashes.

import { formatGBP } from './money.js'

const first = (name) => (name || '').split(' ')[0] || 'there'
const gbp = (n) => formatGBP(n)
const dateUK = (d) => (d ? new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }) : '')
const SIGN = 'Kind regards,'

export const EMAIL_TEMPLATES = [
  { key: 'quote', label: 'Quote to customer' },
  { key: 'report', label: 'Survey report to customer' },
  { key: 'report_quote', label: 'Report + quote together' },
  { key: 'booking', label: 'Booking confirmation (works)' },
  { key: 'insurer', label: 'Submission to insurer' },
  { key: 'payment', label: 'Payment request' },
  { key: 'chaser', label: 'Payment chaser' },
  { key: 'blank', label: 'Blank email' },
]

export function buildEmail(key, { job, quote } = {}) {
  // Coerce null (not just undefined) — a job with no quote passes quote: null,
  // and `= {}` defaults only apply to undefined, so without this buildEmail
  // throws on quote.* and the compose box never populates.
  job = job || {}
  quote = quote || {}
  const name = job.customer_name
  const addr = job.property_address || 'your property'
  const qno = quote.quote_number ? ` (${quote.quote_number})` : ''
  const total = quote.total_inc_vat ? gbp(quote.total_inc_vat) : ''
  const valid = quote.valid_until ? dateUK(quote.valid_until) : ''

  switch (key) {
    case 'quote':
      return {
        subject: `Your quotation from HUBB Group Property Care${quote.quote_number ? ` (${quote.quote_number})` : ''}`,
        attach: ['quote'],
        body:
`Dear ${first(name)},

Please find attached our quotation${qno} for the works at ${addr}.
${total ? `\nThe total for the works is ${total}.` : ''}${valid ? ` This quotation is valid until ${valid}.` : ''}

Should you wish to proceed, or require any further information, please reply to this email or call us.

${SIGN}`,
      }

    case 'report':
      return {
        subject: `Your damp survey report (${addr})`,
        attach: ['report'],
        body:
`Dear ${first(name)},

Thank you for having us out to carry out your damp survey at ${addr}.

Please find your full survey report attached. It sets out what we found on the day, the likely cause of the problem, and our professional recommendations to put it right. It is written to be suitable for your own records and, if required, for submission to insurers, a loss adjuster or your local authority.

If, after reviewing the report, you would like us to prepare a quotation for the recommended works, please reply to this email or call us and we will provide one. We only prepare a quotation on request.

If you have any questions regarding the findings, please do not hesitate to contact us.

${SIGN}`,
      }

    case 'report_quote':
      return {
        subject: `Your survey report and quotation${quote.quote_number ? ` (${quote.quote_number})` : ''}`,
        attach: ['report', 'quote'],
        body:
`Dear ${first(name)},

Thank you for having us out to carry out your damp survey at ${addr}.

Please find attached your full survey report together with our quotation${qno} for the recommended works.
${total ? `\nThe total for the works is ${total}.` : ''}${valid ? ` The quotation is valid until ${valid}.` : ''}

Should you wish to proceed, or require any further information, please reply to this email or call us.

${SIGN}`,
      }

    case 'insurer':
      return {
        subject: `${name || 'Policyholder'}, ${addr}: survey report and quotation for approval`,
        attach: ['report', 'quote'],
        body:
`Dear Sir/Madam,

Please find attached, in relation to your policyholder ${name || ''} at ${addr}, our survey report and quotation${qno} for the remedial works required.
${total ? `\nThe total for the works is ${total}.` : ''}

We should be grateful if you would review the enclosed and confirm authorisation to proceed. Should you require any further information, or a breakdown of any item, please let us know.

Yours faithfully,`,
      }

    case 'payment':
      return {
        subject: `Invoice for works at ${addr}${quote.quote_number ? ` (${quote.quote_number})` : ''}`,
        attach: [],
        body:
`Dear ${first(name)},

The works at ${addr} are now complete. ${total ? `The balance due is ${total}.` : ''}

Payment can be made securely using the link below:

[ PAYMENT LINK ]

Once payment has been received, we will issue your guarantee and any final documentation. Should you have any questions regarding the invoice, please let us know.

${SIGN}`,
      }

    case 'chaser':
      return {
        subject: `Outstanding balance: ${addr}`,
        attach: [],
        body:
`Dear ${first(name)},

Our records show that the balance for the works at ${addr}${total ? ` (${total})` : ''} remains outstanding. If payment has recently been made, please disregard this message.

Payment can be made securely using the link below:

[ PAYMENT LINK ]

If there is anything preventing settlement, please contact us.

${SIGN}`,
      }

    default:
      return { subject: '', attach: [], body: `Dear ${first(name)},\n\n\n\n${SIGN}` }
  }
}
