import { useEffect, useMemo, useState } from 'react'
import { Link, useParams, useNavigate } from 'react-router-dom'
import { useStore } from '../../data/store'
import { jobsIn, invoicesFor, invoiceTotals, divisionById } from '../../data/queries'
import { supabase } from '../../lib/supabase'
import { fmtDay } from '../../lib/dates'
import { formatGBP } from '../../lib/money'
import { Card, PageHeader, Empty, Pill } from '../../components/ui'
import StatusBadge from '../../components/StatusBadge'

import { groupCustomers, findGroup, customerKey } from '../../lib/customers'
import AddSurvey from '../../components/AddSurvey'
const GHL_LOC = '8cAARQonkwxFNfE8lgHP'
export { customerKey }
const STAGE_LABEL = { booked: 'Booked', surveyed: 'Surveyed', survey_paid: 'Fee paid', report_sent: 'Report sent', quote_requested: 'Quote requested', quote_sent: 'Quoted', accepted: 'Won', works_booked: 'Works booked', works_in_progress: 'On site', works_complete: 'Works complete', paid: 'Paid', lost: 'Lost' }

// One customer, everything: surveys (free or paid, clearly), quotes, works, money, guarantees, every message.
export default function Customer() {
  const { key } = useParams()
  const navigate = useNavigate()
  const s = useStore()
  const wanted = decodeURIComponent(key || '')
  const [allSurveys, setAllSurveys] = useState([])
  const [addSurvey, setAddSurvey] = useState(false)
  // Everyone sharing this phone or email, across works jobs and surveys
  const group = useMemo(() => findGroup(groupCustomers([...jobsIn(s, null).map((j) => ({ ...j, _kind: 'works' })), ...allSurveys.map((j) => ({ ...j, _kind: 'survey' }))]), wanted), [s, allSurveys, wanted])
  const works = useMemo(() => (group?.records || []).filter((r) => r._kind === 'works'), [group])
  const [surveys, setSurveys] = useState([])
  const [quotes, setQuotes] = useState([])
  const [guarantees, setGuarantees] = useState([])
  const [messages, setMessages] = useState([])
  const [touches, setTouches] = useState([])
  const [loading, setLoading] = useState(true)
  useEffect(() => {
    (async () => {
      // Pull only this customer's surveys: first by the key, then by every phone/email those records carry.
      const [kind, val] = wanted.split(':')
      const filt = kind === 'p' ? `customer_phone.ilike.%${val.slice(-9)}%` : kind === 'e' ? `customer_email.ilike.${val}` : `customer_name.ilike.${val}`
      const first = (await supabase.from('survey_jobs').select('*').or(filt)).data || []
      const emails = [...new Set(first.map((j) => j.customer_email).filter(Boolean))], phones = [...new Set(first.map((j) => (j.customer_phone || '').replace(/\D/g, '').slice(-9)).filter(Boolean))]
      const more = emails.length || phones.length ? (await supabase.from('survey_jobs').select('*').or([...emails.map((e) => `customer_email.ilike.${e}`), ...phones.map((ph) => `customer_phone.ilike.%${ph}%`)].join(','))).data || [] : []
      const sj = [...new Map([...first, ...more].map((j) => [j.id, j])).values()]
      setAllSurveys(sj)
      const g = findGroup(groupCustomers([...jobsIn(s, null), ...(sj || [])]), wanted)
      const mine = (sj || []).filter((j) => g?.records.some((r) => r.id === j.id)).sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))
      setSurveys(mine)
      const ids = mine.map((j) => j.id)
      if (ids.length) {
        const [q, g, a, t] = await Promise.all([
          supabase.from('quotes').select('id, job_id, quote_number, engine, status, total_inc_vat, sent_to_customer_at, customer_response, customer_responded_at, valid_until, discount_ex_vat, created_at').in('job_id', ids).order('created_at', { ascending: false }),
          supabase.from('guarantees').select('id, job_id, certificate_number, status, commencement_date, expiry_date, guaranteed_value_ex_vat, ibg_provider, pdf_path').in('job_id', ids),
          supabase.from('audit_log').select('job_id, action, detail, created_at').in('job_id', ids).or('action.ilike.%email%,action.ilike.%sent%,action.ilike.%whatsapp%,action.ilike.%confirmation%,action.eq.quote_response,action.eq.discount').order('created_at', { ascending: false }).limit(60),
          supabase.from('job_touches').select('*').in('job_id', ids).order('created_at', { ascending: false }).limit(40),
        ])
        setQuotes(q.data || []); setGuarantees(g.data || []); setMessages(a.data || []); setTouches(t.data || [])
      }
      setLoading(false)
    })()
  }, [wanted])
  const head = surveys[0] || works[0]
  const invs = works.flatMap((j) => invoicesFor(s, j.id).map((i) => ({ ...i, job: j })))
  const vatOf = (j) => divisionById(s, j.division_id)?.vat_rate
  const billed = invs.filter((i) => i.status !== 'draft').reduce((t, i) => t + invoiceTotals(i, vatOf(i.job)).total, 0)
  const outstanding = invs.filter((i) => i.status === 'raised').reduce((t, i) => t + invoiceTotals(i, vatOf(i.job)).total, 0)
  const addr = (a, p) => (a && p && a.toLowerCase().includes(p.toLowerCase()) ? a : [a, p].filter(Boolean).join(", "))
  const addresses = [...new Set([...surveys.map((j) => addr(j.property_address, j.property_postcode)), ...works.map((j) => addr(j.address, j.postcode))])]
  const ghlId = surveys.find((j) => j.ghl_contact_id)?.ghl_contact_id || works.find((j) => j.ghl_contact_id)?.ghl_contact_id
  const isCustomer = works.length > 0 || surveys.some((j) => ['accepted', 'works_booked', 'works_in_progress', 'works_complete', 'paid'].includes(j.pipeline_stage))
  const signed = async (path, name) => { const { data } = await supabase.storage.from('survey-files').createSignedUrl(path, 120, { download: name }); if (data?.signedUrl) window.open(data.signedUrl, '_blank') }

  if (loading) return <p className="p-8 text-white/50">Loading…</p>
  if (!head) return <div className="p-8"><Empty>No customer found. <button onClick={() => navigate('/office/customers')} className="underline">Back to customers</button></Empty></div>
  const name = head.customer_name
  return (
    <>
      <button onClick={() => navigate(-1)} className="mb-3 text-sm text-white/50 hover:text-white">← Back</button>
      <div className="mb-3 flex flex-wrap gap-2">
        <button onClick={() => setAddSurvey(true)} className="rounded-lg border border-brand-yellow px-3 py-1.5 text-sm font-bold text-brand-yellow">+ Add a survey</button>
        <button onClick={() => navigate('/office/jobs/new', { state: { prefill: { customer_name: head.customer_name, customer_phone: head.customer_phone || '', customer_email: head.customer_email || '', address: head.property_address || head.address || '', postcode: head.property_postcode || head.postcode || '' } } })} className="rounded-lg border border-white/20 px-3 py-1.5 text-sm font-bold text-brand-white">+ Add remedial works</button>
      </div>
      {addSurvey && <AddSurvey customer={head} onClose={() => setAddSurvey(false)} onCreated={(j) => { setAddSurvey(false); navigate(`/office/surveys/job/${j.id}`) }} />}
      <PageHeader title={name} subtitle={<span className="flex flex-wrap items-center gap-2">{head.customer_phone && <a href={`tel:${head.customer_phone}`} className="hover:text-white">{head.customer_phone}</a>}{head.customer_email && <a href={`mailto:${head.customer_email}`} className="hover:text-white">{head.customer_email}</a>}
        {isCustomer ? <Pill tone="green">Customer</Pill> : <Pill tone="grey">Prospect</Pill>}
        {surveys.some((j) => j.survey_type === 'free') && <Pill tone="accent">Free survey</Pill>}
        {surveys.some((j) => j.survey_type && j.survey_type !== 'free') && <Pill tone="blue">Paid survey</Pill>}
        {head.customer_type && <Pill tone="grey">{head.customer_type}</Pill>}
        {ghlId && <a href={`https://app.gohighlevel.com/v2/location/${GHL_LOC}/contacts/detail/${ghlId}`} target="_blank" rel="noreferrer" className="text-xs text-white/50 underline hover:text-white">Open in GHL</a>}
      </span>} />

      <div className="mb-4 grid gap-3 sm:grid-cols-4">
        <Stat label="Surveys" value={surveys.length} hint={`${surveys.filter((j) => j.survey_type === 'free').length} free · ${surveys.filter((j) => j.survey_type !== 'free').length} paid`} />
        <Stat label="Remedial works" value={works.length} hint={works.length ? `${works.filter((j) => j.status === 'paid').length} paid` : ''} />
        <Stat label="Billed" value={formatGBP(billed)} hint={outstanding ? `${formatGBP(outstanding)} outstanding` : 'nothing outstanding'} accent={Boolean(outstanding)} />
        <Stat label="Guarantees" value={guarantees.filter((g) => g.status === 'issued').length} hint={guarantees.filter((g) => g.status === 'issued').map((g) => `to ${g.expiry_date?.slice(0, 4)}`).join(', ')} />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Section title="Properties">{addresses.length ? addresses.map((a) => <Row key={a}><span className="text-white/80">{a}</span></Row>) : <Empty>No address on file.</Empty>}</Section>

        <Section title="Surveys">
          {surveys.length ? surveys.map((j) => (
            <Row key={j.id} to={`/office/surveys/job/${j.id}`}>
              <span className="w-28 text-xs text-white/40">{j.job_number}</span>
              <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${j.survey_type === 'free' ? 'bg-brand-yellow/20 text-brand-yellow' : 'bg-sky-500/20 text-sky-300'}`}>{j.survey_type === 'free' ? 'FREE' : 'PAID'}</span>
              <span className="min-w-0 flex-1 truncate text-white/80">{j.property_address}</span>
              <span className="text-xs text-white/50">{fmtDay(j.survey_date)}</span>
              <span className="text-xs font-semibold text-white/70">{j.close_outcome === 'no_works' ? 'No works needed' : STAGE_LABEL[j.pipeline_stage] || j.pipeline_stage || j.status}</span>
            </Row>
          )) : <Empty>No surveys.</Empty>}
        </Section>

        <Section title="Quotes">
          {quotes.length ? quotes.map((q) => (
            <Row key={q.id} to={`/office/surveys/job/${q.job_id}`}>
              <span className="w-28 text-xs text-white/40">{q.quote_number}</span>
              <span className="min-w-0 flex-1 text-white/80">{formatGBP(q.total_inc_vat || 0)} inc VAT{Number(q.discount_ex_vat) ? <span className="text-xs text-white/40"> · {formatGBP(q.discount_ex_vat)} off</span> : ''}</span>
              <span className="text-xs text-white/50">{q.sent_to_customer_at ? `sent ${fmtDay(q.sent_to_customer_at.slice(0, 10))}` : 'not sent'}</span>
              <Pill tone={q.customer_response === 'accepted' ? 'green' : q.customer_response === 'declined' ? 'red' : 'grey'}>{q.customer_response || q.status || 'draft'}</Pill>
            </Row>
          )) : <Empty>No quotes yet.</Empty>}
        </Section>

        <Section title="Remedial works">
          {works.length ? works.map((j) => (
            <Row key={j.id} to={`/office/job/${j.id}`}>
              <span className="w-28 text-xs text-white/40">{j.job_number}</span>
              <span className="min-w-0 flex-1 truncate text-white/80">{j.scope?.length ? `${j.scope.length} scope line${j.scope.length === 1 ? '' : 's'}` : j.address}{j.works_value ? <span className="text-xs text-white/40"> · {formatGBP(j.works_value)} ex VAT</span> : ''}</span>
              <span className="text-xs text-white/50">{j.scheduled_date ? `${fmtDay(j.scheduled_date)}${j.works_days > 1 ? ` · ${j.works_days} days` : ''}` : 'not booked'}</span>
              <StatusBadge slug={divisionById(s, j.division_id)?.slug} status={j.status} />
            </Row>
          )) : <Empty>No works yet.</Empty>}
        </Section>

        <Section title="Money">
          {surveys.filter((j) => j.survey_type !== 'free').map((j) => (
            <Row key={j.id}><span className="w-28 text-xs text-white/40">Survey fee</span><span className="flex-1 text-white/80">{j.job_number}{j.survey_fee_ex_vat != null ? ` · ${formatGBP(j.survey_fee_ex_vat)} ex VAT` : ''}</span><Pill tone={j.payment_received_at || ['survey_paid', 'report_sent', 'quote_requested', 'quote_sent', 'accepted', 'works_booked', 'works_in_progress', 'works_complete', 'paid'].includes(j.pipeline_stage) && j.deposit_stripe_link == null ? 'green' : 'amber'}>{['survey_paid', 'report_sent', 'quote_requested', 'quote_sent', 'accepted', 'works_booked', 'works_in_progress', 'works_complete', 'paid'].includes(j.pipeline_stage) ? 'paid' : j.deposit_stripe_link || j.report_payment_link ? 'requested' : 'not requested'}</Pill></Row>
          ))}
          {invs.length ? invs.map((i) => (
            <Row key={i.id} to={`/office/job/${i.job.id}`}><span className="w-28 text-xs text-white/40">{i.number || 'Invoice'}</span><span className="flex-1 text-white/80">{(i.lines || [])[0]?.description || i.job.job_number} · {formatGBP(invoiceTotals(i, vatOf(i.job)).total)}</span><Pill tone={i.status === 'paid' ? 'green' : i.status === 'raised' ? 'amber' : 'grey'}>{i.status}{i.paid_via ? ` · ${i.paid_via}` : ''}</Pill></Row>
          )) : (!surveys.some((j) => j.survey_type !== 'free') && <Empty>Nothing invoiced yet.</Empty>)}
        </Section>

        <Section title="Guarantees">
          {guarantees.length ? guarantees.map((g) => (
            <Row key={g.id}>
              <span className="w-28 text-xs text-white/40">{g.certificate_number}</span>
              <span className="flex-1 text-white/80">{formatGBP(g.guaranteed_value_ex_vat)} of works · {fmtDay(g.commencement_date)} to {fmtDay(g.expiry_date)}{g.ibg_provider ? ` · insurance backed (${g.ibg_provider})` : ''}</span>
              <Pill tone={g.status === 'issued' ? 'green' : 'red'}>{g.status}</Pill>
              {g.pdf_path && <button onClick={() => signed(g.pdf_path, `${name} - Guarantee ${g.certificate_number}.pdf`)} className="text-xs text-white/60 underline hover:text-white">PDF</button>}
            </Row>
          )) : <Empty>{isCustomer ? 'No guarantee issued yet. Issue it from the survey job once the works are complete and paid.' : 'Guarantees are issued once works are complete and paid.'}</Empty>}
        </Section>

        <Section title="Messages and follow-ups">
          {[...messages.map((m) => ({ at: m.created_at, text: m.detail, kind: m.action })), ...touches.map((t) => ({ at: t.created_at, text: `${t.channel}${t.note ? `: ${t.note}` : ''}${t.next_at ? ` · next ${fmtDay(t.next_at)}` : ''}`, kind: 'touch' }))].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 40).map((m, i) => (
            <Row key={i}><span className="w-28 shrink-0 text-xs text-white/40">{new Date(m.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}</span><span className="flex-1 text-sm text-white/75">{m.text}</span><span className="text-[11px] text-white/35">{m.kind === 'touch' ? 'follow-up' : m.kind.replace(/_/g, ' ')}</span></Row>
          ))}
          {!messages.length && !touches.length && <Empty>Nothing sent or logged yet.</Empty>}
        </Section>
      </div>
    </>
  )
}
const Stat = ({ label, value, hint, accent }) => <Card className="px-4 py-3"><p className={`text-2xl font-extrabold ${accent ? 'text-amber-300' : 'text-white'}`}>{value}</p><p className="text-xs font-semibold text-white/50">{label}</p>{hint && <p className="mt-0.5 text-[11px] text-white/35">{hint}</p>}</Card>
const Section = ({ title, children }) => <Card><p className="border-b border-white/5 px-5 py-3 text-[11px] font-semibold uppercase tracking-wider text-white/40">{title}</p><div className="divide-y divide-white/5">{children}</div></Card>
const Row = ({ to, children }) => to ? <Link to={to} className="flex flex-wrap items-center gap-3 px-5 py-2.5 text-sm hover:bg-white/5">{children}</Link> : <div className="flex flex-wrap items-center gap-3 px-5 py-2.5 text-sm">{children}</div>
