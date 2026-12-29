// What the accountant's pages and the owner's "Accounts check" have in common.
import { useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { accountsApi } from '../../services/apis'
import { Button, Field, Input, Select, Textarea } from '../../components/ui'
import { Modal } from '../../components/modals/Modal'
import { useAuthStore } from '../../store/authStore'
import { toast } from '../../store/toastStore'
import { todayIndia } from '../../utils/dates'

export const FLAGS = {
  TWICE: 'Maybe entered twice', NO_BILL: 'No bill', NO_NUMBER: 'No transaction number', NO_PAYER: 'Payer not written', CHANGED: 'Changed after check',
}

export const useAccountant = () => useAuthStore((s) => s.user)?.role === 'ACCOUNTANT'

// The month, the property and the filters live in the address, so they stay when moving between the pages.
export function useScope() {
  const [params, setParams] = useSearchParams()
  const navigate = useNavigate()
  const accountant = useAccountant()
  const month = params.get('month') || todayIndia().slice(0, 7)
  const propertyId = params.get('property') || ''
  const set = (changes) => setParams((old) => {
    const next = new URLSearchParams(old)
    for (const [key, value] of Object.entries(changes)) if (value) next.set(key, value); else next.delete(key)
    return next
  }, { replace: true })
  const open = (page, extra = {}) => {
    const next = new URLSearchParams({ month, ...(propertyId ? { property: propertyId } : {}), ...extra })
    if (accountant) navigate(`/accounts/${page}?${next}`)
    else { next.set('tab', page); navigate(`/accounts-check?${next}`) }
  }
  return { params, month, propertyId, set, open, query: { month, ...(propertyId ? { propertyId } : {}) } }
}

export const useSetup = () => useQuery({ queryKey: ['accounts', 'setup'], queryFn: accountsApi.setup, staleTime: 5 * 60000 })
export const useRefreshAccounts = () => {
  const qc = useQueryClient()
  return () => { for (const key of ['accounts', 'account-questions']) qc.invalidateQueries({ queryKey: [key] }) }
}

export function ScopePicker({ withMonth = true, withPlaces = true }) {
  const { month, propertyId, set } = useScope()
  const all = useSetup().data?.properties || []
  const places = withPlaces ? all : []
  if (!withMonth && places.length < 2) return null
  return (
    <div className="mb-4 grid gap-3 sm:max-w-lg sm:grid-cols-2">
      {withMonth ? <Field label="Month"><Input type="month" aria-label="Month" value={month} max={todayIndia().slice(0, 7)} onChange={(e) => e.target.value && set({ month: e.target.value })} /></Field> : null}
      {places.length > 1 ? (
        <Field label="Property">
          <Select aria-label="Property" value={propertyId} onChange={(e) => set({ property: e.target.value })}>
            <option value="">All properties</option>
            {places.map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}
          </Select>
        </Field>
      ) : null}
    </div>
  )
}

// `about`: { about, expenseId, managerId, propertyId }, with `personLabel` when somebody else than the owner can be asked.
export function AskModal({ about, subject, personLabel, onClose }) {
  const refresh = useRefreshAccounts()
  const [text, setText] = useState('')
  const [person, setPerson] = useState(Boolean(personLabel))
  const send = useMutation({
    mutationFn: () => accountsApi.ask({ ...about, person, text }),
    onSuccess: ({ question }) => { toast.success(`Question sent to ${question.toName}.`); refresh(); onClose() },
    onError: (e) => toast.error(e.message),
  })
  return (
    <Modal open onClose={onClose} title="Ask a question" footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={send.isPending} disabled={text.trim().length < 2} onClick={() => send.mutate()}>Send</Button></>}>
      <div className="grid gap-4">
        {subject ? <p className="text-sm text-ink-600">About: <strong className="text-ink-950">{subject}</strong></p> : null}
        {personLabel ? <Field label="Ask"><Select value={person ? 'person' : 'owner'} onChange={(e) => setPerson(e.target.value === 'person')}><option value="person">{personLabel}</option><option value="owner">The owner</option></Select></Field> : null}
        <Field label="Question" required><Textarea rows={4} maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} /></Field>
      </div>
    </Modal>
  )
}
