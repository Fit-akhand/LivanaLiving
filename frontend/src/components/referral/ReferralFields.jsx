import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Search } from 'lucide-react'
import { tenantApi } from '../../services/apis'
import { Button, Field, Input } from '../ui'
import { asArray } from '../../utils/collections'
import { nameOf } from '../../utils/format'

export const noReferral = () => ({ kind: 'TENANT', tenant: null, name: '', phone: '', reward: '' })

export const referralFrom = (referral) =>
  referral
    ? {
        kind: referral.tenant ? 'TENANT' : 'OTHER',
        tenant: referral.tenant ? { _id: referral.tenant._id || referral.tenant, name: referral.tenant.name || referral.name, phone: referral.tenant.phone || referral.phone } : null,
        name: referral.tenant ? '' : referral.name,
        phone: referral.tenant ? '' : referral.phone,
        reward: referral.reward || '',
      }
    : noReferral()

// The body the server expects, or null while the referrer is not filled in.
export const referralBody = (value) => {
  const reward = Number(value.reward || 0)
  if (value.kind === 'TENANT') return value.tenant ? { tenantId: value.tenant._id, reward } : null
  return value.name.trim().length > 1 && value.phone.trim() ? { name: value.name.trim(), phone: value.phone.trim(), reward } : null
}

// A search box with the residents listed under it, so one can be picked straight away or searched for.
function ResidentSearch({ onPick }) {
  const [text, setText] = useState('')
  const query = useQuery({ queryKey: ['tenants', { status: 'ALL' }], queryFn: () => tenantApi.list({ status: 'ALL' }), retry: false })
  const q = text.trim().toLowerCase()
  const digits = /^[+\d\s-]+$/.test(q) ? q.replace(/\D/g, '') : ''
  const living = asArray(query.data).filter((t) => t.status !== 'LEFT')
  const matches = living
    .filter((t) => !q || (digits ? String(t.phone).replace(/\D/g, '').includes(digits) : `${t.name} ${nameOf(t.property, '')}`.toLowerCase().includes(q)))
    .sort((a, b) => a.name.localeCompare(b.name))
  const shown = matches.slice(0, 30)

  return (
    <div className="grid gap-2">
      <Field label="Which resident referred them?" required>
        <div className="relative">
          <Search size={17} aria-hidden="true" className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-400" />
          <Input className="pl-10" type="search" value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (shown.length === 1) onPick(shown[0]) } }} placeholder="Search by name, mobile number or property" maxLength={50} />
        </div>
      </Field>
      {query.isLoading ? <p className="text-sm text-ink-500">Loading residents…</p> : null}
      {query.isError ? <p className="text-sm text-danger">{query.error.message}</p> : null}
      {shown.length ? (
        <ul className="max-h-60 divide-y divide-line overflow-y-auto rounded-xl border border-line px-3" aria-label="Residents">
          {shown.map((t) => (
            <li key={t._id}>
              <button type="button" className="flex w-full flex-wrap justify-between gap-2 py-2.5 text-left text-sm hover:text-brand" onClick={() => onPick(t)}>
                <span><strong>{t.name}</strong> · {t.phone}</span><span className="text-xs text-ink-500">{nameOf(t.property)}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {query.data ? (
        <p className="text-xs text-ink-500" role="status">
          {matches.length > shown.length ? `Showing ${shown.length} of ${matches.length}. Type to narrow the list.` : matches.length ? `${matches.length} ${matches.length === 1 ? 'resident' : 'residents'}` : 'No resident found. Use “Someone else” if they do not live here.'}
        </p>
      ) : null}
    </div>
  )
}

// Who referred this person and what they earn for it.
export function ReferralFields({ value, onChange }) {
  const set = (patch) => onChange({ ...value, ...patch })
  const choice = (kind, label) => (
    <label className="flex items-center gap-2 text-sm text-ink-800">
      <input type="radio" name="referrer-kind" className="h-4 w-4 accent-[var(--color-brand)]" checked={value.kind === kind} onChange={() => set({ kind })} />
      {label}
    </label>
  )

  return (
    <fieldset className="grid gap-3 rounded-xl border border-line p-4">
      <legend className="px-1 text-sm font-semibold text-ink-950">Referral</legend>
      <div className="flex flex-wrap gap-4">{choice('TENANT', 'One of our residents')}{choice('OTHER', 'Someone else')}</div>
      {value.kind === 'TENANT' ? (
        value.tenant ? (
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <span>Referred by <strong>{value.tenant.name}</strong> · {value.tenant.phone}</span>
            <Button type="button" size="sm" variant="secondary" onClick={() => set({ tenant: null })}>Change</Button>
          </div>
        ) : <ResidentSearch onPick={(tenant) => set({ tenant })} />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Referrer’s name" required><Input value={value.name} onChange={(e) => set({ name: e.target.value })} maxLength={100} /></Field>
          <Field label="Referrer’s mobile number" required><Input type="tel" value={value.phone} onChange={(e) => set({ phone: e.target.value })} maxLength={16} /></Field>
        </div>
      )}
      <Field label="Referral reward (₹)"><Input type="number" inputMode="numeric" min="0" step="1" value={value.reward} onChange={(e) => set({ reward: e.target.value })} /></Field>
      <p className="text-xs text-ink-500">
        {value.kind === 'TENANT' ? 'After the new person moves in, the owner or a manager takes this off the resident’s unpaid rent.' : 'After the new person moves in, the owner or a manager pays this and marks it paid.'}
      </p>
    </fieldset>
  )
}
