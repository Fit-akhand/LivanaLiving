import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { AlertTriangle, BadgeCheck, BedDouble, CalendarClock, CheckCircle2, Clock, Download, FileSignature, FileText, IdCard, IndianRupee, ShieldCheck, Wallet, Wrench } from 'lucide-react'
import { propertyApi, reportApi } from '../../services/apis'
import { Badge, Button, Card, EmptyState, ErrorState, Input, PageHeader, Select, TableSkeleton, Tabs } from '../../components/ui'
import { Empty, Panel, Stat } from '../../components/dashboard/parts'
import { ExpenseBreakdown } from '../../components/money/ExpenseBreakdown'
import { shortINR } from '../../components/dashboard/charts'
import { useAuthStore } from '../../store/authStore'
import { usePropertyStore } from '../../store/propertyStore'
import { useThemeStore } from '../../store/themeStore'
import { useChartColors } from '../../utils/chartColors'
import { downloadCsv } from '../../utils/csv'
import { formatDate, formatINR } from '../../utils/format'
import { monthLabel, todayIndia } from '../../utils/dates'
import { asArray } from '../../utils/collections'
import { can } from '../../config/authz'
import { PERMISSIONS } from '../../config/permissions'
import { useKept } from '../../utils/useKept'

const RENT = { PAID: ['Paid', 'success'], PARTIAL: ['Part paid', 'warning'], UNPAID: ['Not paid', 'warning'], OVERDUE: ['Overdue', 'danger'], NOT_BILLED: ['No rent raised', 'neutral'] }
const KYC = { VERIFIED: ['Verified', 'success'], SUBMITTED: ['Waiting for check', 'warning'], REJECTED: ['Sent back', 'danger'], NOT_STARTED: ['Not filled', 'neutral'] }
const SIGN = { SIGNED: ['Signed', 'success'], AWAITING_COUNTERSIGN: ['Needs your signature', 'warning'], AWAITING_RESIDENT: ['Resident to sign', 'warning'], NOT_MADE: ['Not made', 'danger'] }
const ENDING = { ENDED: ['Already ended', 'danger'], IN_30: ['Ends in 30 days', 'warning'], IN_60: ['Ends in 31–60 days', 'warning'], LATER: ['Later', 'success'], NO_DATE: ['No end date', 'neutral'] }
const METHODS = { UPI: 'UPI', CASH: 'Cash', BANK_TRANSFER: 'Bank transfer', CHEQUE: 'Cheque', CARD: 'Card', OTHER: 'Other' }
const LATE = [['LATE_7', '1–7 days late'], ['LATE_30', '8–30 days late'], ['LATE_MORE', 'More than 30 days']]
const words = (value) => String(value || '').replaceAll('_', ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase())

// Tappable counts that filter the list below.
function Chips({ options, counts, value, onChange, total }) {
  return (
    <div className="flex flex-wrap gap-2" role="group" aria-label="Filter the list">
      {[['', 'All', total], ...Object.entries(options).map(([key, [label]]) => [key, label, counts[key] || 0])].map(([key, label, n]) => (
        <button key={key || 'all'} type="button" aria-pressed={value === key} onClick={() => onChange(key)} className={`min-h-11 grow whitespace-nowrap rounded-full sm:grow-0 border px-3.5 py-1.5 text-sm font-medium ${value === key ? 'border-brand bg-brand text-white' : 'border-line bg-card text-ink-800 hover:border-brand'}`}>
          {label} <strong>{n}</strong>
        </button>
      ))}
    </div>
  )
}

// A share of a whole with the figure written beside it.
function Meter({ label, part, whole, tone = 'bg-success', money = false }) {
  const pct = whole ? Math.round((part / whole) * 100) : 0
  const show = (n) => (money ? formatINR(n) : n)
  return (
    <div>
      <p className="mb-1 flex flex-wrap justify-between gap-x-2 text-sm"><span className="text-ink-700">{label}</span><span className="tabular font-bold text-ink-950">{show(part)} of {show(whole)} · {pct}%</span></p>
      <div className="h-2.5 overflow-hidden rounded-full bg-ink-100" aria-hidden="true"><div className={`h-full rounded-full ${tone}`} style={{ width: `${pct}%` }} /></div>
    </div>
  )
}

// A searchable list with a download, shown as a table on wide screens and blocks on phones.
function People({ name, rows, columns, filter }) {
  const [search, setSearch] = useKept('search', '')
  const [shown, setShown] = useState(25)
  const q = search.trim().toLowerCase()
  const list = rows.filter((r) => filter(r) && (!q || [r.name, r.phone, r.property, r.place].join(' ').toLowerCase().includes(q)))
  const exportRows = list.map((r) => Object.fromEntries(columns.map(([key, , render, plain]) => [key, plain ? plain(r) : r[key]])))
  return (
    <Card className="p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <Input type="search" className="!w-full sm:!w-72" placeholder="Search name, phone or room…" aria-label="Search this list" value={search} onChange={(e) => { setSearch(e.target.value); setShown(25) }} />
        <Button variant="secondary" size="sm" disabled={!list.length} onClick={() => downloadCsv(name, [['name', 'Name'], ['phone', 'Phone'], ['property', 'Property'], ['place', 'Room · bed'], ...columns.map(([key, label]) => [key, label])], list.map((r, i) => ({ ...r, ...exportRows[i] })))}><Download size={15} /> Download Excel (CSV)</Button>
      </div>
      {!list.length ? <Empty>Nobody matches.</Empty> : (
        <>
          <p className="mb-2 text-xs text-ink-600" role="status">{list.length} resident{list.length === 1 ? '' : 's'}</p>
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full text-sm">
              <thead><tr className="border-b border-line text-left text-xs text-ink-600"><th className="py-2 pr-3">Resident</th><th className="py-2 pr-3">Room · bed</th>{columns.map(([key, label]) => <th key={key} className="py-2 pr-3">{label}</th>)}</tr></thead>
              <tbody>
                {list.slice(0, shown).map((r) => (
                  <tr key={r.tenantId} className="border-b border-line last:border-0">
                    <td className="py-2.5 pr-3"><Link to={`/tenants/${r.tenantId}`} className="font-semibold text-ink-950 hover:text-brand">{r.name}</Link><span className="block text-xs text-ink-600">{r.phone}</span></td>
                    <td className="py-2.5 pr-3">{r.place || '—'}<span className="block text-xs text-ink-600">{r.property}</span></td>
                    {columns.map(([key, , render]) => <td key={key} className="tabular py-2.5 pr-3">{render ? render(r) : r[key]}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ul className="grid gap-2 md:hidden">
            {list.slice(0, shown).map((r) => (
              <li key={r.tenantId} className="rounded-xl border border-line p-3">
                <Link to={`/tenants/${r.tenantId}`} className="font-semibold text-ink-950">{r.name}</Link>
                <p className="text-xs text-ink-600">{[r.place, r.property, r.phone].filter(Boolean).join(' · ')}</p>
                <dl className="mt-2 grid grid-cols-2 gap-2">{columns.map(([key, label, render]) => <div key={key}><dt className="text-[11px] uppercase text-ink-500">{label}</dt><dd className="text-sm">{render ? render(r) : r[key]}</dd></div>)}</dl>
              </li>
            ))}
          </ul>
          {list.length > shown ? <div className="mt-3 flex justify-center"><Button variant="secondary" size="sm" onClick={() => setShown((n) => n + 50)}>Show more ({list.length - shown} left)</Button></div> : null}
        </>
      )}
    </Card>
  )
}

// "₹X more than Nov" / "₹X less than Nov" / "Same as Nov"; " (so far)" while the month is still running.
const shortMonth = (m) => new Date(`${m}-01T00:00:00`).toLocaleDateString('en-IN', { month: 'short' })
const compareText = (now, before, previousMonth, running) => {
  const name = shortMonth(previousMonth)
  const text = now === before ? `Same as ${name}` : `${formatINR(Math.abs(now - before))} ${now > before ? 'more' : 'less'} than ${name}`
  return running ? `${text} (so far)` : text
}
const twoLines = (first, second) => <>{first}{second ? <span className="block">{second}</span> : null}</>

// One row per property with a Total row and a download. `columns` are [key, label, money?].
function ByProperty({ title, name, rows, columns }) {
  if (!rows?.length) return null
  const total = Object.fromEntries(columns.map(([key]) => [key, rows.reduce((sum, r) => sum + (r[key] || 0), 0)]))
  const show = (value, money) => (money ? formatINR(value || 0) : value || 0)
  const plain = [...rows, { property: 'Total', ...total }].map((r) => ({ ...r, ...Object.fromEntries(columns.map(([key, , money]) => [key, money ? r[key] || 0 : r[key] || 0])) }))
  return (
    <Panel title={title} action={<Button variant="secondary" size="sm" onClick={() => downloadCsv(name, [['property', 'Property'], ...columns.map(([key, label]) => [key, label])], plain)}><Download size={15} /> CSV</Button>}>
      <div className="grid gap-2.5 sm:hidden">
        {[...rows, { property: 'All properties', ...total }].map((r) => <Block key={r.property} title={r.property} items={columns.map(([key, label, money]) => [label, show(r[key], money)])} />)}
      </div>
      <div className="hidden overflow-x-auto sm:block">
        <table className="w-full text-sm">
          <thead><tr className="text-left text-xs text-ink-600"><th className="py-1 pr-3">Property</th>{columns.map(([key, label]) => <th key={key} className="py-1 pl-3 text-right">{label}</th>)}</tr></thead>
          <tbody>
            {rows.map((r) => <tr key={r.property} className="border-t border-line"><td className="py-1.5 pr-3">{r.property}</td>{columns.map(([key, , money]) => <td key={key} className="tabular py-1.5 pl-3 text-right">{show(r[key], money)}</td>)}</tr>)}
            <tr className="border-t-2 border-line font-bold text-ink-950"><td className="py-1.5 pr-3">Total</td>{columns.map(([key, , money]) => <td key={key} className="tabular py-1.5 pl-3 text-right">{show(total[key], money)}</td>)}</tr>
          </tbody>
        </table>
      </div>
    </Panel>
  )
}

// One row of a table as a block, for a phone.
function Block({ title, items }) {
  return (
    <div className="rounded-xl border border-line p-3">
      <p className="mb-2 text-sm font-bold text-ink-950">{title}</p>
      <dl className="grid grid-cols-2 gap-x-3 gap-y-2">{items.map(([label, value]) => <div key={label} className="min-w-0"><dt className="text-xs text-ink-600">{label}</dt><dd className="tabular text-sm font-semibold text-ink-950">{value}</dd></div>)}</dl>
    </div>
  )
}

const state = (map) => (row) => <Badge tone={map[row.state]?.[1]}>{map[row.state]?.[0] || row.state}</Badge>
const yes = (value) => (value ? <span className="text-success">Yes</span> : <span className="font-semibold text-danger">Missing</span>)

function Rent({ data, month, onMonth, running }) {
  const user = useAuthStore((s) => s.user)
  const [filter, setFilter] = useKept('rent-filter', '')
  const [late, setLate] = useState('')
  const vs = (now, before) => compareText(now, before, data.previous.month, running)
  const billed = data.rows.length - (data.counts.NOT_BILLED || 0)
  const canRaise = can(user, PERMISSIONS.VIEW_DUES) && can(user, PERMISSIONS.ADD_DUES)
  return (
    <div className="grid grid-cols-1 gap-4">
      {data.hasRent === false ? (
        <Card className="grid gap-3 border-amber-200 bg-warning-bg p-4" role="status">
          <p className="text-sm text-ink-800">
            <strong className="text-ink-950">No rent has been raised for {monthLabel(month)}.</strong> That is why the figures below are zero. Rent is raised from the Rent page.
          </p>
          <div className="flex flex-wrap gap-2">
            {data.lastRentMonth ? <Button onClick={() => onMonth(data.lastRentMonth)}>Show {monthLabel(data.lastRentMonth)}</Button> : null}
            {canRaise ? <Link to="/rent"><Button variant="secondary">Open Rent</Button></Link> : null}
          </div>
        </Card>
      ) : null}
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Stat icon={IndianRupee} tone="blue" label="Rent for the month" value={formatINR(data.billed)} hint={twoLines(`${billed} residents`, vs(data.billed, data.previous.billed))} />
        <Stat icon={CheckCircle2} tone="green" label="Collected" value={formatINR(data.collected)} hint={twoLines(`${data.counts.PAID || 0} paid in full`, vs(data.collected, data.previous.collected))} colorValue />
        <Stat icon={Clock} tone="orange" label="Still pending" value={formatINR(data.pending)} hint={`${(data.counts.UNPAID || 0) + (data.counts.PARTIAL || 0) + (data.counts.OVERDUE || 0)} not fully paid`} />
        <Stat icon={AlertTriangle} tone="red" label="Overdue residents" value={data.counts.OVERDUE || 0} hint="Past the due date" colorValue={Boolean(data.counts.OVERDUE)} />
      </div>
      <Card className="grid gap-3 p-4">
        <Meter label="Residents who have paid in full" part={data.counts.PAID || 0} whole={billed} />
        <Meter label="Rent collected" part={data.collected} whole={data.billed} money />
        <p className="text-xs text-ink-600">Counts payments that are verified against this month’s rent, whenever they came in. Security is not included.</p>
      </Card>
      <div className="grid grid-cols-3 gap-2 sm:gap-3" role="group" aria-label="How late overdue rent is">
        {LATE.map(([key, label]) => (
          <button key={key} type="button" aria-pressed={late === key} onClick={() => setLate((now) => (now === key ? '' : key))} className={`rounded-xl border p-3 text-left ${late === key ? 'border-danger bg-danger-bg' : 'border-line bg-card hover:border-danger'}`}>
            <span className="block text-xs font-semibold text-ink-600">{label}</span>
            <span className="tabular mt-1 block text-lg font-bold text-ink-950">{data.late[key].count} <span className="text-xs font-medium text-ink-600">resident{data.late[key].count === 1 ? '' : 's'}</span></span>
            <span className="tabular block text-sm font-semibold text-danger">{formatINR(data.late[key].amount)}</span>
          </button>
        ))}
      </div>
      <ByProperty title="By property" name={`rent-by-property-${month}`} rows={data.byProperty} columns={[['rent', 'Rent', true], ['collected', 'Collected', true], ['pending', 'Pending', true], ['overdue', 'Overdue residents']]} />
      <Chips options={RENT} counts={data.counts} total={data.rows.length} value={filter} onChange={setFilter} />
      <People name={`rent-${month}`} rows={data.rows} filter={(r) => (!filter || r.state === filter) && (!late || r.late === late)} columns={[
        ['amount', 'Rent', (r) => formatINR(r.amount)], ['paid', 'Paid', (r) => formatINR(r.paid)],
        ['balance', 'Pending', (r) => <strong className={r.balance ? 'text-danger' : ''}>{formatINR(r.balance)}</strong>],
        ['dueDate', 'Due date', (r) => (r.dueDate ? formatDate(r.dueDate) : '—'), (r) => (r.dueDate ? formatDate(r.dueDate) : '')],
        ['daysLate', 'Days late', (r) => (r.daysLate ? <span className="font-semibold text-danger">{r.daysLate}</span> : '—'), (r) => r.daysLate || ''],
        ['state', 'Status', state(RENT), (r) => RENT[r.state]?.[0]],
      ]} />
    </div>
  )
}

function Documents({ data }) {
  const [filter, setFilter] = useKept('second-filter', '')
  return (
    <div className="grid grid-cols-1 gap-4">
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Stat icon={BadgeCheck} tone="green" label="Verified" value={data.counts.VERIFIED || 0} hint={`Of ${data.total} residents`} />
        <Stat icon={Clock} tone="orange" label="Waiting for check" value={data.counts.SUBMITTED || 0} hint="Open and verify" />
        <Stat icon={FileText} tone="red" label="Not filled or sent back" value={(data.counts.NOT_STARTED || 0) + (data.counts.REJECTED || 0)} hint="Needs follow-up" />
        <Stat icon={IdCard} tone="purple" label="No ID photo" value={data.noId} hint={`${data.noPhoto} without their own photo`} />
      </div>
      <Card className="grid gap-3 p-4">
        <Meter label="Documents verified" part={data.counts.VERIFIED || 0} whole={data.total} />
        <Meter label="Police verification done" part={data.police.VERIFIED || 0} whole={data.total} tone="bg-info" />
      </Card>
      <Chips options={KYC} counts={data.counts} total={data.total} value={filter} onChange={setFilter} />
      <People name="documents" rows={data.rows} filter={(r) => !filter || r.state === filter} columns={[
        ['state', 'Documents', state(KYC), (r) => KYC[r.state]?.[0]],
        ['photo', 'Photo', (r) => yes(r.photo), (r) => (r.photo ? 'Yes' : 'Missing')],
        ['idProof', 'ID proof', (r) => yes(r.idProof), (r) => (r.idProof ? 'Yes' : 'Missing')],
        ['police', 'Police', (r) => words(r.police), (r) => words(r.police)],
      ]} />
    </div>
  )
}

function Agreements({ data }) {
  const [by, setBy] = useState('state')
  const [filter, setFilter] = useKept('third-filter', '')
  const choose = (kind) => (value) => { setBy(kind); setFilter(value) }
  return (
    <div className="grid grid-cols-1 gap-4">
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Stat icon={FileSignature} tone="green" label="Signed" value={data.counts.SIGNED || 0} hint={`Of ${data.total} residents`} />
        <Stat icon={FileText} tone="red" label="Not signed yet" value={data.total - (data.counts.SIGNED || 0)} hint={`${data.counts.NOT_MADE || 0} not made at all`} />
        <Stat icon={Clock} tone="orange" label="Ending in 30 days" value={data.ending.IN_30 || 0} hint={`${data.ending.IN_60 || 0} more within 60 days`} />
        <Stat icon={AlertTriangle} tone="red" label="Already ended" value={data.ending.ENDED || 0} hint="Renew or move out" colorValue={Boolean(data.ending.ENDED)} />
      </div>
      <Card className="p-4"><Meter label="Residents with a signed agreement" part={data.counts.SIGNED || 0} whole={data.total} /></Card>
      <p className="text-sm font-semibold text-ink-950">By signature</p>
      <Chips options={SIGN} counts={data.counts} total={data.total} value={by === 'state' ? filter : 'none'} onChange={choose('state')} />
      <p className="text-sm font-semibold text-ink-950">By end date</p>
      <Chips options={ENDING} counts={data.ending} total={data.total} value={by === 'ending' ? filter : 'none'} onChange={choose('ending')} />
      <People name="agreements" rows={data.rows} filter={(r) => !filter || r[by] === filter} columns={[
        ['state', 'Agreement', state(SIGN), (r) => SIGN[r.state]?.[0]],
        ['endDate', 'Ends on', (r) => (r.endDate ? formatDate(r.endDate) : '—'), (r) => (r.endDate ? formatDate(r.endDate) : '')],
        ['ending', 'Expiry', (r) => <Badge tone={ENDING[r.ending][1]}>{ENDING[r.ending][0]}</Badge>, (r) => ENDING[r.ending][0]],
      ]} />
    </div>
  )
}

// One bar per row with its value written out: easy to read on a phone too.
function Ranking({ rows, money = false, label = words }) {
  const most = Math.max(...rows.map((r) => r.amount), 1)
  if (!rows.length) return <Empty>Nothing recorded.</Empty>
  return (
    <ul className="grid gap-3">
      {rows.map((r) => (
        <li key={r.name}>
          <p className="mb-1 flex justify-between gap-2 text-sm"><span className="text-ink-700">{label(r.name)}</span><span className="tabular font-bold text-ink-950">{money ? formatINR(r.amount) : r.amount}</span></p>
          <div className="h-2.5 overflow-hidden rounded-full bg-ink-100" aria-hidden="true"><div className="h-full rounded-full bg-info" style={{ width: `${(r.amount / most) * 100}%` }} /></div>
        </li>
      ))}
    </ul>
  )
}

function Money({ data, month, previousMonth, running, propertyId }) {
  const [opened, setOpened] = useState(null)
  const chart = useChartColors()
  const dark = useThemeStore((s) => s.theme) === 'dark'
  const colors = { rent: dark ? '#6b8cf0' : '#4169e1', expenses: dark ? '#b36f12' : '#c2680c' }
  const hasRent = Boolean(data.months[0] && 'rent' in data.months[0])
  const hasSpent = Boolean(data.months[0] && 'expenses' in data.months[0])
  const bars = [hasRent && ['rent', 'Rent'], hasSpent && ['expenses', 'Expenses']].filter(Boolean)
  const now = data.months.at(-1) || {}
  const before = data.months.find((m) => m.month === previousMonth) || {}
  const vs = (key) => compareText(now[key] || 0, before[key] || 0, previousMonth, running)
  const table = data.months.map((m) => ({ ...m, left: (m.rent || 0) - (m.expenses || 0) }))
  const columns = [['month', 'Month'], hasRent && ['rent', 'Rent'], hasRent && ['security', 'Security'], hasSpent && ['expenses', 'Expenses'], hasRent && hasSpent && ['left', 'Left']].filter(Boolean)
  return (
    <div className="grid grid-cols-1 gap-4">
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {hasRent ? <Stat icon={Wallet} tone="blue" label="Rent collected" value={formatINR(now.rent)} hint={vs('rent')} /> : null}
        {hasRent ? <Stat icon={ShieldCheck} tone="purple" label="Security received" value={formatINR(now.security)} hint="Held for residents, not income" /> : null}
        {hasSpent ? <Stat icon={IndianRupee} tone="orange" label="Spent" value={formatINR(now.expenses)} hint={vs('expenses')} onClick={() => setOpened({ title: `Spent in ${monthLabel(month)}`, params: { month, ...(propertyId ? { propertyId } : {}) } })} /> : null}
        {hasRent && hasSpent ? <Stat icon={CheckCircle2} tone={now.rent >= now.expenses ? 'green' : 'red'} label="Left" value={formatINR(now.rent - now.expenses)} hint="Rent collected minus spent" colorValue /> : null}
      </div>
      <ExpenseBreakdown opened={opened} onClose={() => setOpened(null)} />
      {hasRent ? <p className="text-xs text-ink-600">Rent collected counts rent paid for this month’s bills, whenever it came in. Security received is money held for residents and is given back, so it is shown apart and not counted in “Left”.</p> : null}
      {data.advance ? (
        <Panel title="Advance rent">
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[['Received this month', data.advance.received], ['Used for rent this month', data.advance.used], ['Given back this month', data.advance.returned], ['Still held now', data.advance.heldNow]].map(([label, value]) => (
              <div key={label} className="rounded-xl border border-line p-3">
                <dt className="text-xs text-ink-600">{label}</dt>
                <dd className="tabular mt-1 text-lg font-bold text-ink-950">{formatINR(value)}</dd>
              </div>
            ))}
          </dl>
        </Panel>
      ) : null}
      <Panel title="Last six months" action={<Button variant="secondary" size="sm" onClick={() => downloadCsv(`money-${month}`, columns, table.map((m) => ({ ...m, month: monthLabel(m.month) })))}><Download size={15} /> CSV</Button>}>
        <div className="mb-2 flex gap-4">{bars.map(([key, label]) => <span key={key} className="inline-flex items-center gap-1.5 text-xs text-ink-700"><span className="h-2.5 w-2.5 rounded-full" style={{ background: colors[key] }} aria-hidden="true" />{label}</span>)}</div>
        <div className="h-64">
          <ResponsiveContainer>
            <BarChart data={data.months} margin={{ top: 8, right: 4, left: -8, bottom: 0 }} barGap={2}>
              <CartesianGrid vertical={false} stroke={chart.line} />
              <XAxis dataKey="month" tickFormatter={shortMonth} tick={{ fill: chart.text, fontSize: 12 }} axisLine={false} tickLine={false} />
              <YAxis tickFormatter={shortINR} width={56} tick={{ fill: chart.text, fontSize: 11 }} axisLine={false} tickLine={false} />
              <Tooltip cursor={{ fill: chart.cursor }} labelFormatter={monthLabel} formatter={(v, label) => [formatINR(v), label]} contentStyle={{ borderRadius: 12, border: '1px solid var(--color-line)', background: 'var(--color-paper)', color: 'var(--color-ink-950)', fontSize: 12 }} />
              {bars.map(([key, label]) => <Bar key={key} dataKey={key} name={label} fill={colors[key]} radius={[4, 4, 0, 0]} maxBarSize={28} isAnimationActive={false} />)}
            </BarChart>
          </ResponsiveContainer>
        </div>
        <div className="mt-3 grid gap-2.5 sm:hidden">
          {table.map((m) => <Block key={m.month} title={monthLabel(m.month)} items={columns.filter(([key]) => key !== 'month').map(([key, label]) => [label, formatINR(m[key])])} />)}
        </div>
        <div className="mt-3 hidden overflow-x-auto sm:block">
          <table className="w-full text-sm">
            <thead><tr className="text-left text-xs text-ink-600">{columns.map(([key, label]) => <th key={key} className={`py-1 ${key === 'month' ? 'pr-3' : 'pl-3 text-right'}`}>{label}</th>)}</tr></thead>
            <tbody>
              {table.map((m) => (
                <tr key={m.month} className="border-t border-line">
                  {columns.map(([key]) => (key === 'month'
                    ? <td key={key} className="whitespace-nowrap py-1.5 pr-3">{monthLabel(m.month)}</td>
                    : <td key={key} className={`tabular py-1.5 pl-3 text-right ${key === 'left' && m.left < 0 ? 'font-semibold text-danger' : ''}`}>{formatINR(m[key])}</td>))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
      <ByProperty title="By property" name={`money-by-property-${month}`} rows={data.byProperty} columns={[hasRent && ['rent', 'Rent', true], hasRent && ['security', 'Security', true], hasSpent && ['spent', 'Spent', true]].filter(Boolean)} />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Panel title={`Spent on · ${monthLabel(month)}`}><Ranking rows={data.byCategory} money /></Panel>
        <Panel title={`Collected by · ${monthLabel(month)}`}><Ranking rows={data.byMethod} money label={(m) => METHODS[m] || words(m)} /></Panel>
      </div>
    </div>
  )
}

function Beds({ beds, security }) {
  return (
    <div className="grid grid-cols-1 gap-4">
      {beds ? (
        <>
          <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
            <Stat icon={BedDouble} tone="blue" label="Occupied" value={beds.occupied} hint={`${beds.notice} on notice`} />
            <Stat icon={CheckCircle2} tone="green" label="Vacant" value={beds.vacant} hint="Free to book" />
            <Stat icon={CalendarClock} tone="orange" label="Booked" value={beds.booked} hint="Held for someone moving in" />
            <Stat icon={Wrench} tone="red" label="Under maintenance" value={beds.maintenance} hint="Cannot be booked" />
          </div>
          <Card className="p-4"><Meter label="Beds with someone living there" part={beds.occupied} whole={beds.total} tone="bg-info" /></Card>
          <ByProperty title="Beds by property" name="beds-by-property" rows={beds.byProperty} columns={[['total', 'Beds'], ['occupied', 'Occupied'], ['vacant', 'Vacant'], ['booked', 'Booked'], ['maintenance', 'Maintenance']]} />
        </>
      ) : null}
      {security ? (
        <>
          <div className="grid grid-cols-2 gap-3 xl:grid-cols-3">
            <Stat icon={ShieldCheck} tone="purple" label="Security held now" value={formatINR(security.heldNow)} hint={`${security.residents} resident${security.residents === 1 ? '' : 's'} · to be given back`} />
            <Stat icon={IndianRupee} tone="blue" label="Used for rent" value={formatINR(security.used)} hint="Taken from security for unpaid rent" />
            <Stat icon={Clock} tone="orange" label="Still to receive" value={formatINR(security.toReceive)} hint="Agreed but not paid yet" />
          </div>
          <ByProperty title="Security by property" name="security-by-property" rows={security.byProperty} columns={[['residents', 'Residents'], ['heldNow', 'Held now', true], ['used', 'Used for rent', true], ['toReceive', 'Still to receive', true]]} />
        </>
      ) : null}
    </div>
  )
}

function Work({ complaints, funnel, month }) {
  const rows = (map) => Object.entries(map || {}).map(([name, amount]) => ({ name, amount })).sort((a, b) => b.amount - a.amount)
  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      {funnel ? (
        <Panel title={`Leads in ${monthLabel(month)}`} to="/enquiries" className="lg:col-span-2">
          <div className="grid gap-3">
            <p className="text-sm text-ink-700"><strong className="text-ink-950">{funnel.leads}</strong> new lead{funnel.leads === 1 ? '' : 's'} · <strong className="text-ink-950">{funnel.lost}</strong> lost</p>
            <p className="text-xs text-ink-600">These count only the leads that came in this month.</p>
            <Meter label="Saw a room" part={funnel.visited} whole={funnel.leads} tone="bg-info" />
            <Meter label="Booked" part={funnel.booked} whole={funnel.leads} tone="bg-info" />
            <Meter label="Moved in" part={funnel.movedIn} whole={funnel.leads} />
            <p className="text-sm text-ink-700">In {monthLabel(month)} in all: <strong className="text-ink-950">{funnel.bookingsInMonth}</strong> {funnel.bookingsInMonth === 1 ? 'booking' : 'bookings'} and <strong className="text-ink-950">{funnel.moveInsInMonth}</strong> {funnel.moveInsInMonth === 1 ? 'move-in' : 'move-ins'}, including leads from earlier months.</p>
            <div>
              <Button variant="secondary" size="sm" disabled={!funnel.rows.length} onClick={() => downloadCsv(`leads-${month}`, [['name', 'Name'], ['phone', 'Mobile'], ['property', 'Property'], ['source', 'Came from'], ['status', 'Status'], ['cameOn', 'Came in on']], funnel.rows.map((r) => ({ ...r, source: words(r.source), status: words(r.status), cameOn: formatDate(r.cameOn) })))}><Download size={15} /> Download leads (CSV)</Button>
            </div>
          </div>
        </Panel>
      ) : null}
      {complaints ? (
        <>
          <Panel title="All complaints by status" to="/complaints"><Ranking rows={rows(complaints.byStatus)} /></Panel>
          <Panel title="Open complaints by type"><Ranking rows={rows(complaints.byCategory)} /></Panel>
        </>
      ) : null}
    </div>
  )
}

export function ReportsPage() {
  const current = usePropertyStore((s) => s.currentPropertyId)
  const properties = useQuery({ queryKey: ['properties'], queryFn: propertyApi.list })
  const [params, setParams] = useSearchParams()
  const [propertyId, setPropertyId] = useState(current || '')
  // Follows the property chosen in the workspace switcher.
  useEffect(() => { setPropertyId(current || '') }, [current])
  const [month, setMonth] = useState(todayIndia().slice(0, 7))
  const query = useQuery({ queryKey: ['report', 'summary', propertyId, month], queryFn: () => reportApi.summary({ month, ...(propertyId ? { propertyId } : {}) }), placeholderData: (previous) => previous, refetchOnMount: 'always' })
  const data = query.data
  const tabs = [
    data?.rent && { id: 'rent', label: 'Rent' },
    data?.documents && { id: 'documents', label: 'Documents' },
    data?.agreements && { id: 'agreements', label: 'Agreements' },
    data?.money && { id: 'money', label: 'Money' },
    (data?.beds || data?.security) && { id: 'beds', label: 'Beds & security' },
    (data?.complaints || data?.funnel) && { id: 'work', label: 'Leads & complaints' },
  ].filter(Boolean)
  const tab = tabs.some((t) => t.id === params.get('tab')) ? params.get('tab') : tabs[0]?.id

  return (
    <div>
      <PageHeader title="Reports" description="Who has paid, whose papers are in order, and where the money went." />
      <div className="mb-4 grid gap-3 sm:grid-cols-[260px_200px]">
        <Select value={propertyId} aria-label="Property" onChange={(e) => setPropertyId(e.target.value)}>
          <option value="">All properties</option>
          {asArray(properties.data).map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}
        </Select>
        <Input type="month" aria-label="Month" value={month} max={todayIndia().slice(0, 7)} onChange={(e) => e.target.value && setMonth(e.target.value)} />
      </div>
      {query.isLoading ? <TableSkeleton rows={6} /> : null}
      {query.isError ? <ErrorState message={query.error.message} onRetry={query.refetch} /> : null}
      {data && !tabs.length ? <EmptyState title="No reports for your access" description="Ask the owner to give you access to a property." /> : null}
      {tabs.length ? (
        <>
          <div className="mb-4"><Tabs value={tab} onChange={(next) => setParams((now) => { const p = new URLSearchParams(now); p.set('tab', next); return p }, { replace: true })} tabs={tabs} /></div>
          <div className={query.isPlaceholderData ? 'opacity-60' : ''}>
            {tab === 'rent' ? <Rent data={data.rent} month={data.month} onMonth={setMonth} running={data.running} /> : null}
            {tab === 'documents' ? <Documents data={data.documents} /> : null}
            {tab === 'agreements' ? <Agreements data={data.agreements} /> : null}
            {tab === 'money' ? <Money data={data.money} month={data.month} previousMonth={data.previousMonth} running={data.running} propertyId={propertyId} /> : null}
            {tab === 'beds' ? <Beds beds={data.beds} security={data.security} /> : null}
            {tab === 'work' ? <Work complaints={data.complaints} funnel={data.funnel} month={data.month} /> : null}
          </div>
        </>
      ) : null}
    </div>
  )
}
