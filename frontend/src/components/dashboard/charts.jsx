import { useState } from 'react'
import { Area, AreaChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { useChartColors } from '../../utils/chartColors'
import { formatINR } from '../../utils/format'
import { Key, MoneyCompare, shortINR, useSeries } from './chartSummary'

export { MoneyCompare, shortINR }

const dayLabel = (day) => new Date(`${day}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
const tooltipStyle = {
  borderRadius: 14,
  border: '1px solid var(--color-line)',
  background: 'var(--color-card)',
  color: 'var(--color-ink-950)',
  fontSize: 12,
  boxShadow: 'var(--ll-shadow)',
}

// Money in and money out, day by day, on one scale.
export function MoneyChart({ series }) {
  const colors = useSeries()
  const chart = useChartColors()
  const [table, setTable] = useState(false)
  const lines = [['collection', 'Collection'], ['expenses', 'Expenses']].filter(([key]) => series[0] && key in series[0])
  if (!series.some((d) => d.collection || d.expenses)) {
    return <p className="rounded-xl bg-ink-50 px-4 py-16 text-center text-sm text-ink-600">No money recorded in this period yet.</p>
  }

  return (
    <div className="flex flex-1 flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-4">{lines.map(([key, label]) => <Key key={key} color={colors[key]} label={label} />)}</div>
        <button type="button" className="min-h-11 text-xs font-semibold text-ink-600 underline-offset-2 hover:text-brand hover:underline" aria-pressed={table} onClick={() => setTable(!table)}>
          {table ? 'Show chart' : 'Show as table'}
        </button>
      </div>
      {table ? (
        <div className="max-h-64 overflow-auto">
          <table className="w-full text-sm">
            <thead><tr className="text-left text-xs text-ink-600"><th className="py-1">Day</th>{lines.map(([key, label]) => <th key={key} className="py-1 text-right">{label}</th>)}</tr></thead>
            <tbody>
              {series.filter((d) => d.collection || d.expenses).map((d) => (
                <tr key={d.day} className="border-t border-line"><td className="py-1.5">{dayLabel(d.day)}</td>{lines.map(([key]) => <td key={key} className="tabular py-1.5 text-right">{formatINR(d[key])}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="h-56 sm:h-64">
          <ResponsiveContainer>
            <AreaChart data={series} margin={{ top: 8, right: 8, left: -8, bottom: 0 }}>
              <defs>
                {lines.map(([key]) => (
                  <linearGradient key={key} id={`grad-${key}`} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor={colors[key]} stopOpacity={0.24} />
                    <stop offset="100%" stopColor={colors[key]} stopOpacity={0.01} />
                  </linearGradient>
                ))}
              </defs>
              <CartesianGrid vertical={false} stroke={chart.line} strokeDasharray="3 3" />
              <XAxis dataKey="day" tickFormatter={dayLabel} tick={{ fill: chart.text, fontSize: 11 }} axisLine={false} tickLine={false} minTickGap={28} />
              <YAxis tickFormatter={shortINR} tick={{ fill: chart.text, fontSize: 11 }} axisLine={false} tickLine={false} width={56} />
              <Tooltip contentStyle={tooltipStyle} labelFormatter={dayLabel} formatter={(value, name) => [formatINR(value), name]} />
              {lines.map(([key, label]) => (
                <Area
                  key={key}
                  type="monotone"
                  dataKey={key}
                  name={label}
                  stroke={colors[key]}
                  strokeWidth={2.2}
                  fill={`url(#grad-${key})`}
                  dot={false}
                  activeDot={{ r: 4.5, strokeWidth: 0 }}
                  isAnimationActive={false}
                />
              ))}
            </AreaChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  )
}

// What share of the beds is taken. The list beside it carries every number, so colour is never the only clue.
export function BedDonut({ beds }) {
  const colors = useSeries()
  const parts = [['occupied', 'Occupied'], ['vacant', 'Vacant'], ['maintenance', 'Maintenance'], ['reserved', 'Reserved']]
  const data = parts.map(([key, label]) => ({ key, name: label, value: beds[key] }))
  if (!beds.total) return <p className="rounded-xl bg-ink-50 px-4 py-16 text-center text-sm text-ink-600">No beds added yet.</p>

  return (
    <div className="flex flex-wrap items-center justify-center gap-4">
      <div className="relative h-40 w-40 shrink-0">
        <ResponsiveContainer>
          <PieChart>
            <Pie
              data={data.filter((d) => d.value)}
              dataKey="value"
              nameKey="name"
              innerRadius={54}
              outerRadius={76}
              paddingAngle={data.filter((d) => d.value).length > 1 ? 2.5 : 0}
              cornerRadius={4}
              stroke="none"
              startAngle={90}
              endAngle={-270}
              isAnimationActive={false}
            >
              {data.filter((d) => d.value).map((d) => <Cell key={d.key} fill={colors[d.key]} />)}
            </Pie>
            <Tooltip contentStyle={tooltipStyle} formatter={(value, name) => [`${value} beds`, name]} />
          </PieChart>
        </ResponsiveContainer>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
          <span className="tabular text-2xl font-bold text-ink-950">{Math.round(beds.occupancy)}%</span>
          <span className="text-xs font-medium text-ink-500">Occupied</span>
        </div>
      </div>
      <ul className="grid min-w-[130px] flex-1 gap-2">
        {data.map((d) => (
          <li key={d.key} className="flex items-center justify-between gap-3">
            <Key color={colors[d.key]} label={d.name} />
            <span className="tabular text-sm font-bold text-ink-950">{d.value}</span>
          </li>
        ))}
        <li className="flex justify-between border-t border-line pt-2 text-xs text-ink-600">
          <span>All beds</span>
          <span className="tabular font-semibold text-ink-900">{beds.total}</span>
        </li>
      </ul>
    </div>
  )
}
