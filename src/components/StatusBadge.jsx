import { stageMeta } from '../lib/status'

// Takes the division slug because each division has its own pipeline.
export default function StatusBadge({ slug, status, className = '' }) {
  const { label, badge } = stageMeta(slug, status)
  return (
    <span className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold ${badge} ${className}`}>
      {label}
    </span>
  )
}
