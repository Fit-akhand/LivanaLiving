import { Link } from 'react-router-dom'
import { MessageCircle, Phone } from 'lucide-react'
import { Button, Card } from '../ui'
import { cx, initials } from '../../utils/format'

// The shared look of tenant, manager and property cards.

export function Avatar({ name, icon: Icon, className }) {
  return (
    <span aria-hidden="true" className={cx('flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl border border-line bg-brand-soft font-display text-xl font-bold text-brand', className)}>
      {Icon ? <Icon size={30} strokeWidth={1.6} /> : initials(name)}
    </span>
  )
}

export function Figure({ label, children }) {
  return (
    <div className="min-w-0">
      <dt className="text-[11px] font-semibold uppercase tracking-[0.1em] text-ink-500">{label}</dt>
      <dd className="tabular truncate text-sm font-semibold text-ink-950">{children}</dd>
    </div>
  )
}

export function ContactButtons({ phone, className }) {
  const digits = String(phone || '').replace(/\D/g, '')
  if (digits.length < 10) return null
  return (
    <div className={cx('flex gap-2', className)}>
      <a href={`tel:${phone}`} className="flex-1"><Button size="sm" variant="secondary" className="w-full"><Phone size={14} /> Call</Button></a>
      <a href={`https://wa.me/${digits.length === 10 ? `91${digits}` : digits}`} target="_blank" rel="noreferrer" className="flex-1"><Button size="sm" variant="secondary" className="w-full"><MessageCircle size={14} /> WhatsApp</Button></a>
    </div>
  )
}

export function ProfileCard({ to, label, children, footer }) {
  return (
    <Card className="flex h-full flex-col transition hover:-translate-y-0.5 hover:shadow-lg">
      <Link to={to} aria-label={label} className="grid flex-1 content-start gap-4 p-4 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-inset focus-visible:ring-brand/30">{children}</Link>
      {footer ? <div className="border-t border-line p-3">{footer}</div> : null}
    </Card>
  )
}

export const CardGrid = ({ children }) => <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(300px,100%),1fr))] gap-4">{children}</ul>

export function Bar({ percent }) {
  return <div className="h-2 overflow-hidden rounded-full bg-ink-100" aria-hidden="true"><div className="h-full rounded-full bg-success" style={{ width: `${Math.min(100, percent || 0)}%` }} /></div>
}
