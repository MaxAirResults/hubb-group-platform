import { createContext, useContext } from 'react'

// Which survey section a page is rendered inside: 'free' (David's free surveys),
// 'paid' (the surveyed-and-reported jobs), or null for everything. The shared
// survey pages (Pipeline, AdminJobs) read it and filter themselves.
const Ctx = createContext(null)
export const PcScopeProvider = ({ scope, children }) => <Ctx.Provider value={scope}>{children}</Ctx.Provider>
export const usePcScope = () => useContext(Ctx)
export const inScope = (job, scope) => !scope || (scope === 'free' ? job.survey_type === 'free' : job.survey_type !== 'free')
