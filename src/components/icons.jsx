// Minimal inline icon set (stroke = currentColor so they inherit text colour).
const base = {
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 2,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
  viewBox: '0 0 24 24',
}

export const HomeIcon = (p) => (
  <svg {...base} width="24" height="24" {...p}>
    <path d="M3 10.5 12 3l9 7.5" />
    <path d="M5 9.5V21h14V9.5" />
  </svg>
)

export const ListIcon = (p) => (
  <svg {...base} width="24" height="24" {...p}>
    <path d="M8 6h13M8 12h13M8 18h13" />
    <circle cx="3.5" cy="6" r="1" />
    <circle cx="3.5" cy="12" r="1" />
    <circle cx="3.5" cy="18" r="1" />
  </svg>
)

export const PersonIcon = (p) => (
  <svg {...base} width="24" height="24" {...p}>
    <circle cx="12" cy="8" r="4" />
    <path d="M4 21c0-4 4-6 8-6s8 2 8 6" />
  </svg>
)

export const SearchIcon = (p) => (
  <svg {...base} width="20" height="20" {...p}>
    <circle cx="11" cy="11" r="7" />
    <path d="m20 20-3.5-3.5" />
  </svg>
)

export const PinIcon = (p) => (
  <svg {...base} width="16" height="16" {...p}>
    <path d="M12 21s-7-6-7-11a7 7 0 0 1 14 0c0 5-7 11-7 11Z" />
    <circle cx="12" cy="10" r="2.5" />
  </svg>
)

export const ClockIcon = (p) => (
  <svg {...base} width="16" height="16" {...p}>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 7v5l3 2" />
  </svg>
)

export const CalendarIcon = (p) => (
  <svg {...base} width="16" height="16" {...p}>
    <rect x="3" y="4" width="18" height="17" rx="2" />
    <path d="M3 9h18M8 2v4M16 2v4" />
  </svg>
)

export const ChevronRightIcon = (p) => (
  <svg {...base} width="20" height="20" {...p}>
    <path d="m9 6 6 6-6 6" />
  </svg>
)

export const GridIcon = (p) => (
  <svg {...base} width="20" height="20" {...p}>
    <rect x="3" y="3" width="7" height="7" rx="1" />
    <rect x="14" y="3" width="7" height="7" rx="1" />
    <rect x="3" y="14" width="7" height="7" rx="1" />
    <rect x="14" y="14" width="7" height="7" rx="1" />
  </svg>
)

export const CheckCircleIcon = (p) => (
  <svg {...base} width="20" height="20" {...p}>
    <circle cx="12" cy="12" r="9" />
    <path d="m8.5 12 2.5 2.5 4.5-5" />
  </svg>
)

export const SendIcon = (p) => (
  <svg {...base} width="20" height="20" {...p}>
    <path d="M22 2 11 13" />
    <path d="M22 2 15 22l-4-9-9-4 20-7Z" />
  </svg>
)

export const SparkIcon = (p) => (
  <svg {...base} width="20" height="20" {...p}>
    <path d="M12 3v4M12 17v4M3 12h4M17 12h4M5.6 5.6l2.8 2.8M15.6 15.6l2.8 2.8M18.4 5.6l-2.8 2.8M8.4 15.6l-2.8 2.8" />
    <circle cx="12" cy="12" r="3" />
  </svg>
)

export const TagIcon = (p) => (
  <svg {...base} width="20" height="20" {...p}>
    <path d="M3 12V4a1 1 0 0 1 1-1h8l9 9-9 9-9-9Z" />
    <circle cx="7.5" cy="7.5" r="1.2" />
  </svg>
)

export const UsersIcon = (p) => (
  <svg {...base} width="20" height="20" {...p}>
    <circle cx="9" cy="8" r="3.2" />
    <path d="M3 20c0-3 3-4.5 6-4.5s6 1.5 6 4.5" />
    <path d="M16 4.5a3 3 0 0 1 0 6M21 20c0-2.4-1.6-3.9-3.8-4.4" />
  </svg>
)

export const GearIcon = (p) => (
  <svg {...base} width="20" height="20" {...p}>
    <circle cx="12" cy="12" r="3" />
    <path d="M19 12a7 7 0 0 0-.1-1l2-1.5-2-3.4-2.3 1a7 7 0 0 0-1.7-1l-.3-2.6h-4l-.3 2.6a7 7 0 0 0-1.7 1l-2.3-1-2 3.4 2 1.5a7 7 0 0 0 0 2l-2 1.5 2 3.4 2.3-1a7 7 0 0 0 1.7 1l.3 2.6h4l.3-2.6a7 7 0 0 0 1.7-1l2.3 1 2-3.4-2-1.5a7 7 0 0 0 .1-1Z" />
  </svg>
)

export const MenuIcon = (p) => (
  <svg {...base} width="24" height="24" {...p}>
    <path d="M4 6h16M4 12h16M4 18h16" />
  </svg>
)

export const BellIcon = (p) => (
  <svg {...base} width="22" height="22" {...p}>
    <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
    <path d="M13.73 21a2 2 0 0 1-3.46 0" />
  </svg>
)


// ── Added for the group platform ──────────────────────────────────────
export const LayersIcon = (p) => (
  <svg {...base} width="24" height="24" {...p}>
    <path d="m12 3 9 5-9 5-9-5 9-5Z" /><path d="m3 13 9 5 9-5" />
  </svg>
)
export const PlugIcon = (p) => (
  <svg {...base} width="24" height="24" {...p}>
    <path d="M9 3v6M15 3v6" /><path d="M6 9h12v2a6 6 0 0 1-12 0V9Z" /><path d="M12 17v4" />
  </svg>
)
export const PoundIcon = (p) => (
  <svg {...base} width="24" height="24" {...p}>
    <path d="M15 6a3.5 3.5 0 0 0-6 2.5V18" /><path d="M7 13h7M7 18h10" />
  </svg>
)
export const CameraIcon = (p) => (
  <svg {...base} width="24" height="24" {...p}>
    <path d="M3 8.5A1.5 1.5 0 0 1 4.5 7h2L8 5h8l1.5 2h2A1.5 1.5 0 0 1 21 8.5v9A1.5 1.5 0 0 1 19.5 19h-15A1.5 1.5 0 0 1 3 17.5v-9Z" /><circle cx="12" cy="13" r="3.2" />
  </svg>
)
export const FileIcon = (p) => (
  <svg {...base} width="24" height="24" {...p}>
    <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8l-5-5Z" /><path d="M14 3v5h5" />
  </svg>
)
export const PhoneIcon = (p) => (
  <svg {...base} width="24" height="24" {...p}>
    <path d="M5 3h3.5l1.8 4.3-2.2 1.5a11.5 11.5 0 0 0 5.1 5.1l1.5-2.2L19 13.5V17a2 2 0 0 1-2.2 2A15 15 0 0 1 3 5.2 2 2 0 0 1 5 3Z" />
  </svg>
)
export const BoltIcon = (p) => (
  <svg {...base} width="24" height="24" {...p}>
    <path d="M13 2 4 14h6l-1 8 9-12h-6l1-8Z" />
  </svg>
)
export const PlusIcon = (p) => (
  <svg {...base} width="24" height="24" {...p}>
    <path d="M12 5v14M5 12h14" />
  </svg>
)
export const ArrowRightIcon = (p) => (
  <svg {...base} width="24" height="24" {...p}>
    <path d="M5 12h14M13 6l6 6-6 6" />
  </svg>
)
export const PhotoIcon = (p) => (
  <svg {...base} width="24" height="24" {...p}>
    <rect x="3" y="4" width="18" height="16" rx="2" /><circle cx="9" cy="9.5" r="1.8" /><path d="m21 15-4.5-4.5L7 20" />
  </svg>
)
