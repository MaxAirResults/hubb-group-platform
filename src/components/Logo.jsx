// HUBB Group wordmark. The subtitle is the active division, in its accent -
// the brand line itself tells you which team you are in.
export default function Logo({ subtitle, center = false, className = '' }) {
  return (
    <div className={`flex flex-col leading-tight ${center ? 'items-center' : 'items-start'} ${className}`}>
      <span className="text-2xl font-extrabold tracking-tight">
        <span className="text-brand-yellow">HUBB</span> <span className="text-white">Group</span>
      </span>
      {subtitle && (
        <span className="accent text-[11px] font-semibold uppercase tracking-[0.25em]">{subtitle}</span>
      )}
    </div>
  )
}
