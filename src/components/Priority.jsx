const P = {
  emergency: 'bg-red-500/20 text-red-300',
  urgent: 'bg-amber-500/20 text-amber-300',
}

export default function Priority({ value, className = '' }) {
  if (!P[value]) return null
  return (
    <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${P[value]} ${className}`}>
      {value}
    </span>
  )
}
