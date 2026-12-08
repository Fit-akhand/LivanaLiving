import { Copy } from 'lucide-react'
import { toast } from '../../store/toastStore'

const copy = (label, value) => {
  const manual = () => window.prompt(`Copy the ${label}`, value)
  if (!navigator.clipboard) return manual()
  return navigator.clipboard.writeText(value).then(() => toast.success(`${label} copied.`), manual)
}

// One detail the payer needs, with a button that copies it exactly.
export function CopyRow({ label, value }) {
  if (!value) return null
  return (
    <div className="flex items-center justify-between gap-3 py-2">
      <div className="min-w-0">
        <p className="text-xs text-ink-600">{label}</p>
        <p className="tabular break-all font-semibold text-ink-950">{value}</p>
      </div>
      <button type="button" onClick={() => copy(label, value)} aria-label={`Copy ${label}`} className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl border border-line px-3 text-sm font-semibold text-ink-700 transition hover:border-brand hover:text-brand">
        <Copy size={15} aria-hidden="true" /> Copy
      </button>
    </div>
  )
}

export function BankDetails({ bank }) {
  if (!bank) return null
  return (
    <div className="divide-y divide-line">
      <CopyRow label="Account holder name" value={bank.accountHolderName} />
      <CopyRow label="Account number" value={bank.accountNumber} />
      <CopyRow label="IFSC" value={bank.ifsc} />
      <CopyRow label="Bank name" value={bank.bankName} />
    </div>
  )
}
