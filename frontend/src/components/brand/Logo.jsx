import { BRAND } from '../../config/brand'
import { useThemeStore } from '../../store/themeStore'
import { cx } from '../../utils/format'

// The full round logo with the name inside. Needs room: below about 96px the name is too small to read,
// so headers use BrandLockup instead.
export function FullLogo({ className, onPaper = false }) {
  const theme = useThemeStore((s) => s.theme)
  const dark = theme === 'dark' && !onPaper
  return <img src={dark ? '/livana-logo-dark.webp' : '/livana-logo.webp'} alt={BRAND.name} className={cx('object-contain', className)} />
}

// The building mark beside the name, for sidebars and top bars.
export function BrandLockup({ className, tagline = true, small = false }) {
  return (
    <span className={cx('flex min-w-0 items-center gap-2.5', className)}>
      <img src="/livana-mark-sm.png" alt="" className={cx('shrink-0 object-contain', small ? 'h-8 w-8' : 'h-10 w-10')} />
      <span className="min-w-0 text-left">
        <span className={cx('block whitespace-nowrap font-display font-semibold leading-tight text-ink-950', small ? 'text-base' : 'text-lg')}>{BRAND.name}</span>
        {tagline ? <span className="block truncate text-[10.5px] font-medium leading-tight tracking-wide text-gold-strong">{BRAND.tagline}</span> : null}
      </span>
    </span>
  )
}
