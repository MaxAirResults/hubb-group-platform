import { useEffect } from 'react'

// Surface primitives. Dark cards on near-black, the live app's look.

export function Card({ as: As = 'div', className = '', children, ...rest }) {
  return (
    <As className={`rounded-2xl border border-white/10 bg-white/[0.03] ${className}`} {...rest}>
      {children}
    </As>
  )
}

export function PageHeader({ title, subtitle, actions }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        <h1 className="text-2xl font-extrabold text-white">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-white/50">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  )
}

export function Stat({ label, value, hint, accent = false }) {
  return (
    <Card className="p-4">
      <p className="text-[11px] font-semibold uppercase tracking-wider text-white/40">{label}</p>
      <p className={`mt-1.5 text-3xl font-extrabold tabular ${accent ? 'accent' : 'text-white'}`}>{value}</p>
      {hint && <p className="mt-1 text-xs text-white/40">{hint}</p>}
    </Card>
  )
}

export function Button({ variant = 'primary', size = 'md', className = '', children, ...rest }) {
  const v = {
    primary: 'accent-bg text-black hover:brightness-110 disabled:opacity-40 disabled:hover:brightness-100',
    ghost: 'border border-white/15 text-white/80 hover:bg-white/5 disabled:opacity-40',
    danger: 'border border-red-500/40 text-red-300 hover:bg-red-500/10',
    subtle: 'text-white/60 hover:bg-white/5 hover:text-white',
  }[variant]
  const sz = size === 'sm' ? 'min-h-8 px-3 text-xs' : size === 'lg' ? 'min-h-12 px-5 text-base' : 'min-h-10 px-4 text-sm'
  return (
    <button
      className={`inline-flex items-center justify-center gap-2 rounded-xl font-semibold transition ${v} ${sz} ${className}`}
      {...rest}
    >
      {children}
    </button>
  )
}

export function Pill({ tone = 'grey', children }) {
  const t = {
    grey: 'bg-white/10 text-white/60',
    green: 'bg-emerald-500/15 text-emerald-300',
    amber: 'bg-amber-500/15 text-amber-300',
    red: 'bg-red-500/15 text-red-300',
    accent: 'accent-soft accent',
    blue: 'bg-sky-500/15 text-sky-300',
  }[tone]
  return <span className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-bold ${t}`}>{children}</span>
}

export function Empty({ children }) {
  return <p className="px-4 py-10 text-center text-sm text-white/40">{children}</p>
}

export function Modal({ open, onClose, title, children, footer }) {
  useEffect(() => {
    if (!open) return
    const onKey = (e) => e.key === 'Escape' && onClose()
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open, onClose])
  if (!open) return null
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-0 sm:items-center sm:p-6" onClick={onClose}>
      <div
        className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-2xl border border-white/10 bg-neutral-900 sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
          <h2 className="text-base font-bold text-white">{title}</h2>
          <button onClick={onClose} className="text-white/40 hover:text-white">✕</button>
        </div>
        <div className="px-5 py-4">{children}</div>
        {footer && <div className="flex justify-end gap-2 border-t border-white/10 px-5 py-3">{footer}</div>}
      </div>
    </div>
  )
}

// A Labelled key/value pair for detail panels.
export function KV({ label, children }) {
  return (
    <div>
      <p className="text-[11px] font-semibold uppercase tracking-wider text-white/35">{label}</p>
      <div className="mt-0.5 text-sm text-white/85">{children}</div>
    </div>
  )
}
