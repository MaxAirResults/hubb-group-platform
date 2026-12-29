// Grey placeholders in the shape of the content, instead of a spinner.
export function SkeletonCards({ n = 3 }) {
  return <div className="space-y-3">{Array.from({ length: n }).map((_, i) => <div key={i} className="h-20 animate-pulse rounded-xl border border-white/10 bg-white/5" />)}</div>
}
export function SkeletonPage() {
  return <div className="mx-auto max-w-md space-y-3 px-5 pt-8"><div className="h-7 w-2/3 animate-pulse rounded bg-white/10" /><div className="h-4 w-1/2 animate-pulse rounded bg-white/5" /><div className="mt-6 h-28 animate-pulse rounded-xl bg-white/5" /><div className="h-28 animate-pulse rounded-xl bg-white/5" /></div>
}
