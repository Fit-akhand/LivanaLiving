// The photo or PDF of a bill: chosen on the form, or added and taken off on the expense itself.
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { FileText, Trash2, Upload } from 'lucide-react'
import { expenseApi } from '../../services/apis'
import { PhotoButton } from '../camera/PhotoButton'
import { toast } from '../../store/toastStore'
import { formatDate } from '../../utils/format'

export function BillPicker({ onPick, disabled }) {
  return (
    <div className="flex flex-wrap gap-2">
      <PhotoButton title="Bill" label="Take photo" disabled={disabled} onPhoto={onPick} />
      <label className={`inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-ink-200 px-3 text-sm font-medium text-ink-700 focus-within:ring-4 focus-within:ring-brand/20 hover:border-brand ${disabled ? 'pointer-events-none opacity-60' : ''}`}>
        <Upload size={16} aria-hidden="true" /> {disabled ? 'Saving…' : 'Choose photo or PDF'}
        <input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" className="sr-only" disabled={disabled} onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; if (file) onPick(file) }} />
      </label>
    </div>
  )
}

export function ExpenseBills({ expense, mayChange }) {
  const qc = useQueryClient()
  const done = (text) => () => {
    toast.success(text)
    for (const key of ['expense', 'expenses', 'expense-summary']) qc.invalidateQueries({ queryKey: [key] })
  }
  const fail = (e) => toast.error(e.message)
  const add = useMutation({ mutationFn: (file) => expenseApi.addBill(expense._id, file), onSuccess: done('Bill added.'), onError: fail })
  const remove = useMutation({ mutationFn: (id) => expenseApi.removeBill(expense._id, id), onSuccess: done('Bill taken off.'), onError: fail })
  const bills = expense.bills || []
  return (
    <div className="grid gap-3">
      {bills.map((b) => (
        <div key={b._id} className="flex items-center gap-3 rounded-xl border border-line p-2">
          <a href={expenseApi.billUrl(expense._id, b._id)} target="_blank" rel="noopener noreferrer" className="flex min-w-0 flex-1 items-center gap-3 text-sm font-semibold text-brand">
            {b.mimeType === 'application/pdf'
              ? <span className="grid h-14 w-14 shrink-0 place-items-center rounded-lg bg-brand-soft"><FileText size={22} aria-hidden="true" /></span>
              : <img src={expenseApi.billUrl(expense._id, b._id)} alt="Bill" loading="lazy" className="h-14 w-14 shrink-0 rounded-lg border border-line object-cover" />}
            <span className="min-w-0 break-words">Open the bill<span className="block text-xs font-normal text-ink-500">Added by {b.addedByName || '—'} · {formatDate(b.addedAt)}</span></span>
          </a>
          {mayChange ? <button type="button" className="grid h-11 w-11 shrink-0 place-items-center rounded-lg text-ink-500 hover:text-danger" aria-label="Take off this bill" disabled={remove.isPending} onClick={() => { if (window.confirm('Take this bill off the expense?')) remove.mutate(b._id) }}><Trash2 size={16} /></button> : null}
        </div>
      ))}
      {!bills.length ? <p className="text-sm text-ink-600">{expense.receiptUrl ? 'This older entry has a bill link.' : 'No bill added.'}</p> : null}
      {mayChange && bills.length < 5 ? <BillPicker disabled={add.isPending} onPick={(file) => add.mutate(file)} /> : null}
    </div>
  )
}
