import { useThemeStore } from '../../store/themeStore'
import { formatINR } from '../../utils/format'

// Both sets were checked for colour-blind separation and contrast on their own background.
export const SERIES = {
  light: { collection: '#3a62d8', expenses: '#c2680c', occupied: '#3a62d8', vacant: '#0d9488', maintenance: '#c2680c', reserved: '#7c3aed' },
  dark: { collection: '#7698f8', expenses: '#d98a2b', occupied: '#7698f8', vacant: '#14b8a6', maintenance: '#d98a2b', reserved: '#a78bfa' },
}

export const useSeries = () => SERIES[useThemeStore((s) => s.theme)] || SERIES.light

export const shortINR = (value) => {
  const n = Math.abs(value)
  const short = n >= 1e7 ? `${+(n / 1e7).toFixed(1)}Cr` : n >= 1e5 ? `${+(n / 1e5).toFixed(1)}L` : n >= 1000 ? `${+(n / 1000).toFixed(1)}k` : String(n)
  return `${value < 0 ? '−' : ''}₹${short}`
}

export function Key({ color, label }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-700">
      <span className="h-2.5 w-2.5 rounded-full" style={{ background: color }} aria-hidden="true" />
      {label}
    </span>
  )
}

// Money in against money out for the chosen period, as two bars on one scale (zero Recharts weight).
export function MoneyCompare({ collection, expenses }) {
  const colors = useSeries()
  const most = Math.max(collection, expenses, 1)
  const net = collection - expenses
  return (
    <div className="grid gap-4">
      {[['Collection', collection, colors.collection], ['Expenses', expenses, colors.expenses]].map(([label, value, color]) => (
        <div key={label}>
          <div className="mb-1.5 flex items-baseline justify-between gap-2">
            <Key color={color} label={label} />
            <span className="tabular text-sm font-bold text-ink-950">{formatINR(value)}</span>
          </div>
          <div className="h-2.5 overflow-hidden rounded-full bg-ink-100" aria-hidden="true">
            <div className="h-full rounded-full transition-all duration-300" style={{ width: `${(value / most) * 100}%`, background: color }} />
          </div>
        </div>
      ))}
      <div className="rounded-xl border border-line/70 bg-ink-50/70 p-3.5">
        <p className="text-xs font-medium text-ink-600">{net >= 0 ? 'Left after expenses' : 'Spent more than collected'}</p>
        <p className={`tabular mt-0.5 text-2xl font-bold ${net >= 0 ? 'text-success' : 'text-danger'}`}>{formatINR(net)}</p>
        {collection ? <p className="mt-0.5 text-xs text-ink-500">Expenses are {Math.round((expenses / collection) * 100)}% of collection</p> : null}
      </div>
    </div>
  )
}
