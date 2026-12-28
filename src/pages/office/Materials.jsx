import { useStore } from '../../data/store'
import { materialsToOrder } from '../../data/queries'
import { useDivision } from '../../context/DivisionContext'
import { fmtDay, todayISO } from '../../lib/dates'
import { Card, PageHeader, Stat, Empty, Button } from '../../components/ui'
import { MaterialRow } from '../../components/WorksPanel'
import { Link } from 'react-router-dom'

// Everything still to get, across every works job in the team, soonest start
// first. The one page to open before ringing the merchant.
export default function Materials() {
  const s = useStore()
  const { division, isAll, divisionId, role, isGroupOwner } = useDivision()
  const groups = materialsToOrder(s, isAll ? null : divisionId)
  const items = groups.flatMap((g) => g.items)
  const late = items.filter((m) => m.needed_by && m.needed_by < todayISO())
  const canEdit = isGroupOwner || role === 'admin'
  const copyAll = () => {
    const text = groups.map((g) => `${g.job.customer_name}, ${g.job.postcode}${g.job.scheduled_date ? ` - starts ${fmtDay(g.job.scheduled_date)}` : ''}\n${g.items.filter((m) => m.status === 'to_order').map((m) => `- ${m.qty} x ${m.description}${m.supplier ? ` (${m.supplier})` : ''}`).join('\n')}`).join('\n\n')
    navigator.clipboard?.writeText(text).then(() => window.alert('Copied')).catch(() => window.prompt('Copy this', text))
  }
  return (
    <>
      <PageHeader title="Materials to order" subtitle={isAll ? 'Every team' : division.name} actions={items.some((m) => m.status === 'to_order') && <Button size="sm" variant="subtle" onClick={copyAll}>Copy the "to order" list</Button>} />
      <div className="mb-6 grid gap-3 sm:grid-cols-3">
        <Stat label="To order" value={items.filter((m) => m.status === 'to_order').length} accent />
        <Stat label="Ordered, not delivered" value={items.filter((m) => m.status === 'ordered').length} />
        <Stat label="Late" value={late.length} hint={late.length ? 'Needed-by date has passed' : 'Nothing late'} />
      </div>
      {groups.length ? groups.map((g) => (
        <Card key={g.job.id} className="mb-4 p-5">
          <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
            <Link to={`/office/job/${g.job.id}`} className="text-sm font-bold text-white hover:underline">{g.job.customer_name} <span className="font-normal text-white/40">· {g.job.job_number} · {g.job.postcode}</span></Link>
            <span className={`text-xs ${g.job.scheduled_date && g.job.scheduled_date <= todayISO() ? 'text-amber-300' : 'text-white/45'}`}>{g.job.scheduled_date ? `Starts ${fmtDay(g.job.scheduled_date)}` : 'No start date yet'}{g.job.owner_id ? ` · ${s.people.find((p) => p.id === g.job.owner_id)?.full_name?.split(' ')[0]}` : ''}</span>
          </div>
          <ul className="space-y-2">{g.items.map((m) => <MaterialRow key={m.id} m={m} isAdmin={canEdit} />)}</ul>
        </Card>
      )) : <Card><Empty>Nothing to order. Materials appear here from each job's list.</Empty></Card>}
    </>
  )
}
