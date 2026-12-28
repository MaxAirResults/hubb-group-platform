// Simple brand spinner. `light` for dark backgrounds.
export default function Spinner({ light = false, className = '' }) {
  return (
    <span
      className={`inline-block h-5 w-5 animate-spin rounded-full border-2 border-current border-t-transparent ${
        light ? 'text-brand-white' : 'text-brand-black'
      } ${className}`}
      role="status"
      aria-label="Loading"
    />
  )
}
