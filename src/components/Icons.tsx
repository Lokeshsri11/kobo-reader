interface IconProps {
  size?: number
}

const S = (p: IconProps) => ({
  width: p.size ?? 22,
  height: p.size ?? 22,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.8,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
})

export const IconBack = (p: IconProps) => (
  <svg {...S(p)}><path d="M15 18l-6-6 6-6" /></svg>
)
export const IconChevronRight = (p: IconProps) => (
  <svg {...S(p)}><path d="M9 6l6 6-6 6" /></svg>
)
export const IconChevronLeft = (p: IconProps) => (
  <svg {...S(p)}><path d="M15 6l-6 6 6 6" /></svg>
)
export const IconPlus = (p: IconProps) => (
  <svg {...S(p)}><path d="M12 5v14M5 12h14" /></svg>
)
export const IconSearch = (p: IconProps) => (
  <svg {...S(p)}><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></svg>
)
export const IconBookmark = ({ filled, ...p }: IconProps & { filled?: boolean }) => (
  <svg {...S(p)} fill={filled ? 'currentColor' : 'none'}>
    <path d="M6.5 4.5h11a0 0 0 0 1 0 0V20l-5.5-3.4L6.5 20V4.5a0 0 0 0 1 0 0z" />
  </svg>
)
export const IconToc = (p: IconProps) => (
  <svg {...S(p)}><path d="M4 6h16M4 12h16M4 18h10" /></svg>
)
export const IconTypography = (p: IconProps) => (
  <svg {...S(p)}><path d="M4 19L10.5 5h1L18 19" /><path d="M6.8 14h8.4" /><path d="M20 19h-6.5" opacity="0" /></svg>
)
export const IconPdf = (p: IconProps) => (
  <svg {...S(p)}><path d="M7 3h7l5 5v13a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z" /><path d="M14 3v5h5" /><path d="M9 13h6M9 17h4" /></svg>
)
export const IconBook = (p: IconProps) => (
  <svg {...S(p)}><path d="M12 6.5C10.5 4.9 8.2 4 5 4v14c3.2 0 5.5.9 7 2.5 1.5-1.6 3.8-2.5 7-2.5V4c-3.2 0-5.5.9-7 2.5z" /><path d="M12 6.5V20" /></svg>
)
export const IconClose = (p: IconProps) => (
  <svg {...S(p)}><path d="M6 6l12 12M18 6L6 18" /></svg>
)
export const IconTrash = (p: IconProps) => (
  <svg {...S(p)}><path d="M4 7h16" /><path d="M9 7V4h6v3" /><path d="M6.5 7l1 13h9l1-13" /><path d="M10 11v5M14 11v5" /></svg>
)
export const IconEdit = (p: IconProps) => (
  <svg {...S(p)}><path d="M4 20h4L20 8l-4-4L4 16v4z" /><path d="M13.5 6.5l4 4" /></svg>
)
export const IconDownload = (p: IconProps) => (
  <svg {...S(p)}><path d="M12 4v11" /><path d="M7 11l5 5 5-5" /><path d="M4 20h16" /></svg>
)
export const IconUpload = (p: IconProps) => (
  <svg {...S(p)}><path d="M12 16V5" /><path d="M7 9l5-5 5 5" /><path d="M4 20h16" /></svg>
)
export const IconAlert = (p: IconProps) => (
  <svg {...S(p)}><circle cx="12" cy="12" r="9" /><path d="M12 7.5v5.5" /><circle cx="12" cy="16.5" r="0.4" fill="currentColor" stroke="none" /><circle cx="12" cy="16.6" r="0.9" fill="currentColor" stroke="none" /></svg>
)
export const IconMore = (p: IconProps) => (
  <svg {...S(p)}><circle cx="5" cy="12" r="1.4" fill="currentColor" stroke="none" /><circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none" /><circle cx="19" cy="12" r="1.4" fill="currentColor" stroke="none" /></svg>
)
export const IconSort = (p: IconProps) => (
  <svg {...S(p)}><path d="M8 9l4-4 4 4" /><path d="M8 15l4 4 4-4" /></svg>
)
export const IconHighlight = (p: IconProps) => (
  <svg {...S(p)}><path d="M9 15l-4 4" /><path d="M12.5 3.5l8 8L11 21H5v-6l7.5-11.5z" opacity="0" /><path d="M6 16.5L15.5 7a2.1 2.1 0 0 1 3 3L9 20H6v-3.5z" /></svg>
)
export const IconDiscover = (p: IconProps) => (
  <svg {...S(p)}><circle cx="12" cy="12" r="9" /><path d="M15.8 8.2l-2.1 5.3-5.5 2.3 2.1-5.3z" /></svg>
)
export const IconExternal = (p: IconProps) => (
  <svg {...S(p)}><path d="M14 4h6v6" /><path d="M20 4L9.5 14.5" /><path d="M19 13.5V19a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h5.5" /></svg>
)
