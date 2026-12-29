// Whose money paid it. Online: the one name from Rent rules, never typed. Cash: a person must be chosen.
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { expenseApi } from '../../services/apis'
import { Button, Field, Select } from '../ui'
import { useAuthStore } from '../../store/authStore'
import { ROLES } from '../../config/permissions'
import { isOnline, payerName } from '../../utils/expenses'

const KINDS = { OWNER: 'Owner', MANAGER: 'Manager', EMPLOYEE: 'Employee' }

export const usePayers = (propertyId) => useQuery({
  queryKey: ['expense-payers', propertyId], queryFn: () => expenseApi.payers({ propertyId }), enabled: Boolean(propertyId),
})

// `before` is the entry being changed: what it says now stays unless something else is chosen.
export function SpentBy({ propertyId, method, value, onChange, before }) {
  const owner = useAuthStore((s) => s.user)?.role === ROLES.BUSINESS_OWNER
  const query = usePayers(propertyId)
  const online = isOnline(method)

  if (query.isError) return <p className="text-sm text-danger" role="alert">{query.error.message} <button type="button" className="min-h-11 font-semibold underline" onClick={() => query.refetch()}>Retry</button></p>

  if (online) {
    const stays = before && before.paymentMethod === method
    const name = before?.payerKey === 'online' ? before.paidBy.name : stays && value !== 'online' ? null : query.data?.online
    return (
      <div className="rounded-xl border border-line bg-ink-50 p-3 text-sm">
        <p className="text-ink-600">Money from: <strong className="text-ink-950">{name || 'Not written'}</strong></p>
        {!name && !query.isLoading && !query.data?.online ? (
          <p className="mt-1 text-ink-600">The name for online payments is not set yet. {owner ? <Link className="font-semibold text-brand underline" to="/rent-rules">Set it in Rent rules</Link> : 'The owner sets it in Rent rules.'} You can still save.</p>
        ) : null}
        {!name && stays && query.data?.online ? <Button type="button" variant="secondary" size="sm" className="mt-2" onClick={() => onChange('online')}>Write “{query.data.online}”</Button> : null}
      </div>
    )
  }

  const people = query.data?.people || []
  const person = before && !['none', 'online'].includes(before.payerKey) ? before : null
  const mustChoose = method === 'CASH' && !(before && before.payerKey === 'none' && before.paymentMethod === 'CASH')
  return (
    <Field label={method === 'CASH' ? 'Who spent the cash' : 'Who paid'} required={mustChoose} hint="The person whose cash was used, not who is typing this.">
      <Select value={value || ''} onChange={(e) => onChange(e.target.value)}>
        <option value="">{query.isLoading ? 'Loading…' : mustChoose ? 'Choose a person…' : 'Not written'}</option>
        {person && !people.some((p) => p.id === person.payerKey) ? <option value={person.payerKey}>{payerName(person)}</option> : null}
        {people.map((p) => <option key={p.id} value={p.id}>{p.name} ({KINDS[p.kind]})</option>)}
      </Select>
    </Field>
  )
}
