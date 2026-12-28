// The context objects live here, away from the providers and hooks, so a hot
// reload of AuthContext.jsx or DivisionContext.jsx can't mint a new context
// and strand the mounted providers (the "useAuth needs AuthProvider" error in
// dev). Nothing else imports this file directly.
import { createContext } from 'react'

export const AuthCtx = createContext(null)
export const DivisionCtx = createContext(null)
