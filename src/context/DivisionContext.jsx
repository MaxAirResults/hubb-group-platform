import { useContext, useEffect, useMemo, useState } from 'react'
import { useStore, rememberDivision } from '../data/store'
import { membershipsOf, roleIn } from '../data/queries'
import { useAuth } from './AuthContext'
import { DivisionCtx as Ctx } from './contexts'

// Which team you are looking at.
//
// This is a VIEW FILTER, not the security boundary. The divisions offered
// here come from division membership (plus the group-owner flag), and
// row-level security enforces the same membership underneath - so nothing
// you could do to this value widens what the database will return.
//
// The active division is derived during render, never set in an effect, so
// a hard refresh can't paint a page before the division exists.

const KEY = 'hubb.demo.division'
export const ALL = 'all'

const read = () => {
  try { return localStorage.getItem(KEY) } catch { return null }
}

export function DivisionProvider({ children }) {
  const s = useStore()
  const { profile } = useAuth()
  const [chosen, setChosen] = useState(read)

  const divisions = useMemo(() => {
    if (!profile) return []
    if (profile.is_group_owner) return s.divisions.filter((d) => d.active)
    const mine = membershipsOf(s, profile.id).map((m) => m.division_id)
    return s.divisions.filter((d) => mine.includes(d.id) && d.active)
  }, [s, profile])

  // The whole-group view: the owner, or anyone who runs the office in every team they belong to
  // (Francesca, Lewis), so they can see both businesses at once.
  const canSeeAll = divisions.length > 1 && (Boolean(profile?.is_group_owner) || divisions.every((d) => ['admin', 'manager'].includes(roleIn(s, profile, d.id))))

  const divisionId = useMemo(() => {
    if (!profile) return null
    if (chosen === ALL && canSeeAll) return ALL
    if (divisions.some((d) => d.id === chosen)) return chosen
    if (divisions.some((d) => d.id === profile.last_division_id)) return profile.last_division_id
    return divisions[0]?.id ?? null
  }, [profile, chosen, divisions, canSeeAll])

  const select = (id) => {
    setChosen(id)
    try { localStorage.setItem(KEY, id) } catch { /* ignore */ }
    if (profile) rememberDivision(profile.id, id)
  }

  const isAll = divisionId === ALL
  const division = isAll ? null : divisions.find((d) => d.id === divisionId) || null

  useEffect(() => {
    const root = document.documentElement.style
    const accent = division?.accent ?? '#f5c518'
    root.setProperty('--accent', accent)
    root.setProperty('--accent-soft', `${accent}24`)
  }, [division])

  const role = isAll ? 'admin' : roleIn(s, profile, divisionId)
  const isField = role === 'engineer' || role === 'surveyor'

  return (
    <Ctx.Provider value={{ divisions, division, divisionId, isAll, canSeeAll, select, role, isField,
      isGroupOwner: Boolean(profile?.is_group_owner) }}>
      {children}
    </Ctx.Provider>
  )
}

export function useDivision() {
  const ctx = useContext(Ctx)
  if (!ctx) throw new Error('useDivision needs DivisionProvider')
  return ctx
}
