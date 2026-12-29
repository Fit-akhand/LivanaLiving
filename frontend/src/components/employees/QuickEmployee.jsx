// Add someone without leaving the expense form: a person working now, or one who already left.
import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { employeeApi } from '../../services/apis'
import { Button, Field, Input } from '../ui'
import { DateInput } from '../ui/DateInput'
import { Modal } from '../modals/Modal'
import { todayIndia } from '../../utils/dates'
import { toast } from '../../store/toastStore'

const EMPTY = { name: '', designation: '', joinDate: '', salary: '', leftDate: '', owed: '' }

export function QuickEmployee({ open, left, propertyId, onClose, onAdded }) {
  const qc = useQueryClient()
  const [form, setForm] = useState(EMPTY)
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value })
  const add = useMutation({
    mutationFn: () => employeeApi.create({
      propertyId, name: form.name.trim(), designation: form.designation.trim(), joinDate: form.joinDate, salary: form.salary === '' ? null : Number(form.salary),
      ...(left ? { leftDate: form.leftDate, owedAtLeaving: Math.round(Number(form.owed) || 0) } : {}),
    }),
    onSuccess: async (employee) => {
      toast.success(`${employee.name} added.`)
      setForm(EMPTY)
      qc.invalidateQueries({ queryKey: ['employees'] })
      await qc.invalidateQueries({ queryKey: ['salary-people'] })
      onAdded(employee)
    },
    onError: (e) => toast.error(e.message),
  })
  const ready = form.name.trim().length > 1 && form.designation.trim().length > 1 && form.joinDate && (!left || form.leftDate)
  return (
    <Modal
      open={open} onClose={onClose} title={left ? 'Add someone who left' : 'Add new employee'}
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={add.isPending} disabled={!ready} onClick={() => add.mutate()}>Add</Button></>}
    >
      <div className="grid gap-4">
        <Field label="Full name" required><Input maxLength={100} value={form.name} onChange={set('name')} /></Field>
        <Field label="Role" required hint="For example: Cook, Cleaner, Guard."><Input maxLength={60} value={form.designation} onChange={set('designation')} /></Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Joining date" required><DateInput value={form.joinDate} max={todayIndia()} onChange={set('joinDate')} /></Field>
          {left
            ? <Field label="Last working day" required><DateInput value={form.leftDate} max={todayIndia()} onChange={set('leftDate')} /></Field>
            : <Field label="Monthly salary (₹)" hint="Leave empty if not confirmed."><Input type="number" min="0" inputMode="numeric" value={form.salary} onChange={set('salary')} /></Field>}
        </div>
        {left ? <Field label="Salary still to pay (₹)"><Input type="number" min="0" step="1" inputMode="numeric" value={form.owed} onChange={set('owed')} /></Field> : null}
      </div>
    </Modal>
  )
}
