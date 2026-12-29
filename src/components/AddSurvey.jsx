import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'

// Add another survey to an existing customer: free (David quotes on site) or paid
// (report). Creates the job on the same contact so it shows on the customer page
// and the GHL card. Book the slot on the GHL calendar too if the customer should
// get GHL's confirmation and reminder.
export default function AddSurvey({ customer, onClose, onCreated }) {
  const today = new Date(); const ymd = new Date(today - today.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
  const [f, setF] = useState({ survey_type: 'free', survey_date: ymd, survey_time: '10:00', assigned_surveyor_id: '', property_address: customer.property_address || customer.address || '', property_postcode: customer.property_postcode || customer.postcode || '', notes: '' })
  const [surveyors, setSurveyors] = useState([])
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  useEffect(() => { supabase.from('pc_profiles').select('id, full_name, email').eq('role', 'surveyor').then(({ data }) => setSurveyors(data || [])) }, [])
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  async function create() {
    setBusy(true); setErr('')
    const { data: { user } } = await supabase.auth.getUser()
    let start = 300
    try { const { data: num } = await supabase.rpc('generate_job_number'); const m = String(num || '').match(/(\d+)\s*$/); if (m) start = Math.max(300, parseInt(m[1], 10)) } catch { /* fall back */ }
    const year = new Date().getFullYear()
    for (let n = start; n < start + 200; n++) {
      const { data, error } = await supabase.from('survey_jobs').insert({
        job_number: `SRV-${year}-${String(n).padStart(4, '0')}`, status: 'booked', pipeline_stage: 'booked',
        customer_name: customer.customer_name, customer_phone: customer.customer_phone || '', customer_email: customer.customer_email || '',
        property_address: f.property_address, property_postcode: f.property_postcode, survey_date: f.survey_date || null, survey_time: f.survey_time || null,
        survey_type: f.survey_type, assigned_surveyor_id: f.assigned_surveyor_id || null, ghl_contact_id: customer.ghl_contact_id || null, customer_type: customer.customer_type || null,
        notes: f.notes || null, created_by: user?.id,
      }).select('id, job_number').single()
      if (!error) {
        // Card and owner in GHL (best effort)
        try { const { data: { session } } = await supabase.auth.getSession(); await fetch('/api/pc/assign', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token || ''}` }, body: JSON.stringify({ jobId: data.id, surveyorId: f.assigned_surveyor_id || null }) }) } catch { /* ignore */ }
        onCreated(data); return
      }
      if (!/duplicate|unique/i.test(error.message)) { setErr(error.message); break }
    }
    setBusy(false)
  }
  const inp = 'mt-1 w-full rounded-lg border border-white/15 bg-neutral-900 px-3 py-2 text-sm text-white outline-none focus:border-brand-yellow'
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" onClick={onClose}>
      <div className="w-full max-w-md rounded-2xl bg-neutral-900 p-5 text-white" onClick={(e) => e.stopPropagation()}>
        <h3 className="text-lg font-extrabold">Add a survey for {customer.customer_name}</h3>
        <p className="mt-1 text-xs text-white/50">Same customer, new survey. It shows on their page and moves their GHL card. For GHL's own confirmation and reminder texts, also book the slot on the GHL calendar.</p>
        <div className="mt-3 flex gap-2">
          {[['free', 'Free survey (quote on site)'], ['standard', 'Paid survey (report)'], ['advanced', 'Paid, advanced']].map(([v, l]) => <button key={v} onClick={() => setF({ ...f, survey_type: v })} className={`flex-1 rounded-lg px-2 py-2 text-xs font-bold ${f.survey_type === v ? 'bg-brand-yellow text-brand-black' : 'bg-white/10 text-white/70'}`}>{l}</button>)}
        </div>
        <div className="mt-3 grid grid-cols-2 gap-3">
          <label className="text-xs text-white/60">Date<input type="date" value={f.survey_date} onChange={set('survey_date')} className={inp} /></label>
          <label className="text-xs text-white/60">Time<input type="time" value={f.survey_time} onChange={set('survey_time')} className={inp} /></label>
          <label className="col-span-2 text-xs text-white/60">Surveyor<select value={f.assigned_surveyor_id} onChange={set('assigned_surveyor_id')} className={inp}><option value="">— Office to assign —</option>{surveyors.map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}</select></label>
          <label className="col-span-2 text-xs text-white/60">Property address<input value={f.property_address} onChange={set('property_address')} className={inp} /></label>
          <label className="text-xs text-white/60">Postcode<input value={f.property_postcode} onChange={set('property_postcode')} className={inp} /></label>
          <label className="col-span-2 text-xs text-white/60">Why (e.g. insurer wants a report)<input value={f.notes} onChange={set('notes')} className={inp} /></label>
        </div>
        {err && <p className="mt-2 text-sm text-status-declined">{err}</p>}
        <div className="mt-4 flex gap-2">
          <button onClick={onClose} className="flex-1 rounded-xl border border-white/15 py-2.5 text-sm font-semibold">Cancel</button>
          <button onClick={create} disabled={busy || !f.property_address} className="flex-1 rounded-xl bg-brand-yellow py-2.5 text-sm font-bold text-brand-black disabled:opacity-50">{busy ? 'Adding…' : 'Add survey'}</button>
        </div>
      </div>
    </div>
  )
}
