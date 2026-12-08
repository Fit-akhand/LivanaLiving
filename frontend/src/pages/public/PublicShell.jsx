import { ThemeToggle } from '../../components/ui/ThemeToggle'
import { Card } from '../../components/ui'
import { BrandLockup } from '../../components/brand/Logo'
import { BRAND } from '../../config/brand'
import { cx } from '../../utils/format'

// Frame for pages anyone can open from a link or QR code, without signing in.
export function PublicShell({ children, wide = false, subtitle }) {
  return (
    <div className="min-h-screen px-4 py-5 sm:px-6">
      <div className={cx('mx-auto', wide ? 'max-w-4xl' : 'max-w-md')}>
        <header className="mb-5 flex items-center justify-between gap-3">
          <BrandLockup />
          <ThemeToggle />
        </header>
        {subtitle ? <p className="mb-3 text-xs font-semibold uppercase tracking-[0.16em] text-ink-400">{subtitle}</p> : null}
        <main className="grid gap-4">{children}</main>
        <footer className="py-8 text-center text-xs text-ink-500">{BRAND.name} · {BRAND.audience}</footer>
      </div>
    </div>
  )
}

export function PublicMessage({ title, children }) {
  return (
    <Card className="p-6 text-center">
      <h1 className="font-display text-2xl text-ink-950">{title}</h1>
      {children ? <div className="mt-2 text-sm text-ink-600">{children}</div> : null}
    </Card>
  )
}
