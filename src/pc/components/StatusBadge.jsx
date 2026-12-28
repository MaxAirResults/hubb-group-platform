import { statusMeta } from '../lib/status'

export default function StatusBadge({ status, className = '' }) {
  const { label, badge } = statusMeta(status)
  return (
    <span
      className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold ${badge} ${className}`}
    >
      {label}
    </span>
  )
}
