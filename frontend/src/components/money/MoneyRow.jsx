import { Link } from 'react-router-dom'
import { formatINR } from '../../utils/format'

// One line of money: what and who on the left, the amount on the right. Opens the record it came from.
export function MoneyRow({ title, detail, amount, out, link }) {
  const body = (
    <>
      <span className="min-w-0 flex-1 break-words"><span className="block font-medium text-ink-950">{title}</span>{detail ? <span className="block text-xs text-ink-600">{detail}</span> : null}</span>
      {amount == null ? null : <span className={`tabular shrink-0 font-semibold ${out ? 'text-danger' : 'text-ink-950'}`}>{out ? '− ' : ''}{formatINR(amount)}</span>}
    </>
  )
  const style = 'flex min-h-11 items-center justify-between gap-3 py-2 text-sm'
  return link ? <Link to={link} className={`${style} hover:text-brand`}>{body}</Link> : <div className={style}>{body}</div>
}

// A sum written out, one step per line.
export function SumLines({ lines }) {
  return (
    <dl className="divide-y divide-line text-sm">
      {lines.filter(Boolean).map(([label, value, kind]) => (
        <div key={label} className={`flex items-baseline justify-between gap-3 py-2 ${kind === 'total' ? 'text-base font-bold text-ink-950' : ''}`}>
          <dt className={kind === 'total' ? '' : 'text-ink-600'}>{label}</dt>
          <dd className="tabular shrink-0 text-ink-950">{kind === 'minus' && value ? '− ' : ''}{formatINR(value)}</dd>
        </div>
      ))}
    </dl>
  )
}
