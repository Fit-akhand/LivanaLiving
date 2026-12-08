// One resident's rent and the day their rent cycle starts. Bills that already have money on them are not touched.
import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { rentApi } from '../../services/apis'
import { Button, Field, Input, Select, TableSkeleton } from '../ui'
import { Modal } from '../modals/Modal'
import { toast } from '../../store/toastStore'
import { asArray } from '../../utils/collections'
import { formatINR } from '../../utils/format'

const DAYS = Array.from({ length: 28 }, (_, i) => i + 1)
const ordinal = (n) => `${n}${[, 'st', 'nd', 'rd'][n % 10 > 3 || [11, 12, 13].includes(n % 100) ? 0 : n % 10] || 'th'}`

function Form({ tenant, plan, onClose }) {
  const qc = useQueryClient()
  const [rent, setRent] = useState(String(plan.monthlyRent))
  const [day, setDay] = useState(String(plan.dueDay))
  const save = useMutation({
    mutationFn: () => rentApi.savePlan(tenant._id, { ...(Number(rent) !== plan.monthlyRent ? { monthlyRent: Number(rent) } : {}), ...(Number(day) !== plan.dueDay ? { dueDay: Number(day) } : {}) }),
    onSuccess: (result) => {
      toast.success(result.updated ? `Saved. ${result.updated} unpaid bill${result.updated === 1 ? '' : 's'} changed to match.` : 'Saved. It applies to the bills made from now on.')
      ;['rent-dues', 'tenants', 'tenant', 'rent-plans', 'collectable', 'dashboard', 'payments'].forEach((key) => qc.invalidateQueries({ queryKey: [key] }))
      onClose()
    },
    onError: (e) => toast.error(e.errors?.[0]?.message || e.message),
  })
  const same = Number(rent) === plan.monthlyRent && Number(day) === plan.dueDay
  const submit = (e) => {
    e.preventDefault()
    if (!(Number(rent) >= 0) || rent === '') return toast.error('Enter the monthly rent.')
    return same ? onClose() : save.mutate()
  }
  return (
    <form id="rent-plan" className="grid gap-4" onSubmit={submit}>
      <Field label="Monthly rent (₹)" required><Input type="number" min="0" step="1" inputMode="numeric" value={rent} onChange={(e) => setRent(e.target.value)} /></Field>
      <Field label="Rent cycle starts on day" hint={`Each month’s bill is made on this day, now the ${ordinal(plan.dueDay)}.`}>
        <Select value={day} onChange={(e) => setDay(e.target.value)}>{DAYS.map((d) => <option key={d} value={d}>{ordinal(d)} of every month</option>)}</Select>
      </Field>
      <p className="text-sm text-ink-600">Bills that already have money on them, and old bills, stay as they are. This month’s and later bills with nothing paid follow the new rent and day. Now: {formatINR(plan.monthlyRent)}, day {plan.dueDay}.</p>
      <div className="flex justify-end gap-2"><Button variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" loading={save.isPending}>Save</Button></div>
    </form>
  )
}

export function RentPlanModal({ open, onClose, tenant }) {
  const query = useQuery({ queryKey: ['rent-plans', { tenantId: tenant?._id }], queryFn: () => rentApi.plans({ tenantId: tenant._id }), enabled: open && Boolean(tenant) })
  const plan = asArray(query.data)[0]
  return (
    <Modal open={open} title={`Update profile: rent and cycle for ${tenant?.name || ''}`} onClose={onClose}>
      {query.isLoading ? <TableSkeleton rows={2} /> : null}
      {query.isError ? <p className="text-sm text-danger">{query.error.message}</p> : null}
      {query.data && !plan ? <p className="text-sm text-ink-600">This resident has no rent plan yet.</p> : null}
      {plan ? <Form key={plan._id} tenant={tenant} plan={plan} onClose={onClose} /> : null}
    </Modal>
  )
}
