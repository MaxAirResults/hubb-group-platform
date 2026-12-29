import { useStore, setCompany, setTemplate } from '../../data/store'
import PushCard from '../../components/PushCard'
import { useDivision } from '../../context/DivisionContext'
import { Card, PageHeader, Empty, Pill } from '../../components/ui'
import { Field, TextInput, TextArea } from '../../components/form'

const TEMPLATE_META = {
  booking_confirmed: { label: 'Booking confirmed', when: 'When a booking lands from GHL, and again when an engineer is assigned' },
  invoice: { label: 'Invoice + payment link', when: 'The moment the engineer submits a job sheet - every day on a multi-day job' },
  report: { label: 'Report', when: 'The moment the customer pays' },
  payment_reminder: { label: 'Payment reminder', when: 'When the office sends one from the Invoices page' },
}
const PLACEHOLDERS = '{{first_name}} {{customer_name}} {{address}} {{postcode}} {{date}} {{time}} {{engineer}} {{job_number}} {{invoice_number}} {{total}} {{payment_link}} {{company_phone}}'

// What goes on the documents, and what the automatic messages say. Kept as
// plain data so the backend only has to fill in the blanks and send.
export default function Settings({ templatesOnly = false }) {
  const s = useStore()
  const { division, isAll } = useDivision()
  if (isAll) return <><PageHeader title="Settings" subtitle="Settings are per division" /><Card><Empty>Pick a division in the sidebar.</Empty></Card></>
  const d = s.divisions.find((x) => x.id === division.id)
  const co = d.settings.company || {}
  const tpl = d.settings.templates || {}
  const C = (k) => ({ defaultValue: co[k] || '', onBlur: (e) => setCompany(d.id, { [k]: e.target.value }) })

  return (
    <>
      {!templatesOnly && <PageHeader title="Settings" subtitle={`${d.name} - ${d.legal_entity}`} />}
      <div className="grid gap-5 lg:grid-cols-2">
        {!templatesOnly && (
        <Card className="p-5">
          <h2 className="mb-1 text-sm font-bold text-white">On the documents</h2>
          <p className="mb-4 text-xs text-white/45">Printed on every report and invoice for this division.</p>
          <Field label="Address"><TextInput {...C('address')} /></Field>
          <div className="grid gap-x-4 sm:grid-cols-2">
            <Field label="Phone"><TextInput {...C('phone')} /></Field>
            <Field label="Email"><TextInput {...C('email')} /></Field>
            <Field label="Company number"><TextInput {...C('company_no')} /></Field>
            <Field label="VAT number"><TextInput {...C('vat_no')} /></Field>
          </div>
          <Field label="Bank details (on the invoice)"><TextInput {...C('bank')} /></Field>
          <label className="mt-2 flex items-center gap-3 text-sm text-white/80"><input type="checkbox" defaultChecked={co.engineer_alerts === true} onChange={(e) => setCompany(d.id, { engineer_alerts: e.target.checked })} className="h-4 w-4 accent-[var(--accent)]" /><span>Email engineers when a job is assigned, moved or cancelled<span className="block text-[11px] text-white/40">Off means the office tells them. On means the app emails them each time.</span></span></label>
          <Field label="Payment terms (on the invoice)"><TextArea rows={2} {...C('payment_terms')} /></Field>
        </Card>
        )}

        <div className="space-y-5">
          {Object.entries(TEMPLATE_META).map(([k, meta]) => {
            const t = tpl[k]
            if (!t) return null
            return (
              <Card key={k} className="p-5">
                <div className="mb-1 flex items-center justify-between">
                  <h2 className="text-sm font-bold text-white">{meta.label}</h2>
                  <Pill tone={t.channel === 'email' ? 'accent' : t.channel === 'none' ? 'grey' : 'green'}>{t.channel === 'email' ? 'Email' : t.channel === 'none' ? 'Sent by GHL' : 'WhatsApp via GHL'}</Pill>
                </div>
                <p className="mb-3 text-xs text-white/45">{t.channel === 'none' ? 'GHL sends this itself from its own workflow; the platform stays out of it.' : t.channel === 'whatsapp' ? `${meta.when}. Goes out as the approved WhatsApp template in GHL - the text below is what that template should say; the platform fills the contact fields and fires it.` : `${meta.when}.`}</p>
                {t.channel === 'email' && <Field label="Subject"><TextInput defaultValue={t.subject || ''} onBlur={(e) => setTemplate(d.id, k, { subject: e.target.value })} /></Field>}
                {t.channel !== 'none' && <Field label="Message"><TextArea rows={t.channel === 'email' ? 6 : 3} defaultValue={t.body} onBlur={(e) => setTemplate(d.id, k, { body: e.target.value })} /></Field>}
              </Card>
            )
          })}
          <p className="text-[11px] leading-relaxed text-white/35">Placeholders: <span className="font-mono">{PLACEHOLDERS}</span></p>
        </div>
      </div>
    </>
  )
}
