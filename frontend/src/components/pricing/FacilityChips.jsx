import { Check } from 'lucide-react'

export function FacilityChips({ items, empty = 'Ask us about facilities.' }) {
  if (!items?.length) return <p className="text-sm text-ink-600">{empty}</p>
  return (
    <ul className="flex flex-wrap gap-2">
      {items.map((name) => (
        <li key={name} className="inline-flex items-center gap-1.5 rounded-full border border-line bg-card px-3 py-1.5 text-sm text-ink-900">
          <Check size={14} className="shrink-0 text-gold-strong" aria-hidden="true" />{name}
        </li>
      ))}
    </ul>
  )
}
