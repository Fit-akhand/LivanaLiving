import { lazy, Suspense, useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import {
  AlertTriangle, BadgeCheck, BarChart3, BedDouble, BookOpen, Building2, CalendarCheck, CalendarClock, ChartNoAxesColumn, CheckCircle2, Circle, Clock, DoorOpen, FileText, IndianRupee,
  Landmark, LogOut, Megaphone, MessageSquareWarning, PhoneCall, Plus, ReceiptText, UserCog, UserPlus, UserRound, Users, UtensilsCrossed, Wallet,
} from 'lucide-react'
import { dashboardApi, payrollApi } from '../../services/apis'
import { Card, ErrorState, Select, Skeleton } from '../../components/ui'
import { Delta, Empty, Greeting, IconCircle, Line, Panel, QuickActions, Stat } from '../../components/dashboard/parts'
import { EndlessRow } from '../../components/dashboard/EndlessRow'
import { CollectRent } from '../../components/money/CollectRent'
import { ExpenseBreakdown } from '../../components/money/ExpenseBreakdown'
import { MoneyCompare } from '../../components/dashboard/chartSummary'

const LazyMoneyChart = lazy(() =>
  import('../../components/dashboard/charts').then((m) => ({ default: m.MoneyChart }))
)
const LazyBedDonut = lazy(() =>
  import('../../components/dashboard/charts').then((m) => ({ default: m.BedDonut }))
)
import { usePropertyStore } from '../../store/propertyStore'
import { useAuthStore } from '../../store/authStore'
import { can } from '../../config/authz'
import { PERMISSIONS, ROLES } from '../../config/permissions'
import { cx, formatDate, formatINR } from '../../utils/format'
import { monthLabel, todayIndia } from '../../utils/dates'

const shortMonth = (month) => new Date(`${month}-01T00:00:00`).toLocaleDateString('en-IN', { month: 'short' })
const dayOnly = (day) => Number(day.slice(8))
const METHOD = { CASH: 'Cash', UPI: 'UPI', ONLINE: 'Bank transfer' }

const lastMonths = (count = 12) => {
  const [year, month] = todayIndia().split('-').map(Number)
  return Array.from({ length: count }, (_, i) => {
    const date = new Date(Date.UTC(year, month - 1 - i, 1))
    return date.toISOString().slice(0, 7)
  })
}

function Loading() {
  return (
    <div className="grid gap-4" aria-busy="true">
      <Skeleton className="h-14 w-72 max-w-full" />
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">{Array.from({ length: 8 }).map((_, i) => <Skeleton key={i} className="h-28 rounded-2xl" />)}</div>
      <Skeleton className="h-72 rounded-2xl" />
    </div>
  )
}

// Last month's salaries still to pay or not worked out yet. Only for people who run salaries (the server sends null to others).
const salaryItem = (due) => {
  if (!due || (!due.toPay && !due.notCalculated)) return null
  const words = monthLabel(due.month)
  const notYet = due.notCalculated ? `${due.notCalculated} not calculated yet` : ''
  return {
    to: `/payroll?month=${due.month}`, icon: Wallet, tone: 'orange',
    title: due.toPay ? `${words}: ${due.toPay} salar${due.toPay === 1 ? 'y' : 'ies'} to pay` : `${words} salaries not worked out yet`,
    sub: due.toPay ? [formatINR(due.toPayAmount), notYet].filter(Boolean).join(' · ') : notYet,
  }
}

function Alerts({ data, rentTo, salary }) {
  const items = [
    salaryItem(salary),
    data.dues?.overdueTenants && { to: rentTo, icon: AlertTriangle, tone: 'red', title: `${data.dues.overdueTenants} resident${data.dues.overdueTenants === 1 ? ' has' : 's have'} overdue rent`, sub: `${formatINR(data.dues.overdue)} to collect` },
    data.collection?.waiting.count && { to: '/payments', icon: Clock, tone: 'orange', title: `${data.collection.waiting.count} payment${data.collection.waiting.count === 1 ? '' : 's'} to verify`, sub: formatINR(data.collection.waiting.amount) },
    data.agreements?.nextMonth + data.agreements?.thisMonth && { to: '/agreements-ending', icon: CalendarClock, tone: 'orange', title: `${data.agreements.nextMonth + data.agreements.thisMonth} agreement${data.agreements.nextMonth + data.agreements.thisMonth === 1 ? '' : 's'} ending soon`, sub: 'This month and next' },
    data.agreements?.ended && { to: '/agreements-ending', icon: FileText, tone: 'red', title: `${data.agreements.ended} agreement${data.agreements.ended === 1 ? '' : 's'} already ended`, sub: 'Renew or record the move-out' },
    data.complaints?.open && { to: '/complaints', icon: MessageSquareWarning, tone: 'purple', title: `${data.complaints.open} open complaint${data.complaints.open === 1 ? '' : 's'}`, sub: data.complaints.high ? `${data.complaints.high} high priority` : 'None urgent' },
    data.bookings?.newEnquiries && { to: '/enquiries', icon: PhoneCall, tone: 'blue', title: `${data.bookings.newEnquiries} new enquir${data.bookings.newEnquiries === 1 ? 'y' : 'ies'}`, sub: 'Waiting for a call' },
  ].filter(Boolean)

  return (
    <Panel title="Needs attention">
      {items.length ? <ul>{items.map(({ title, ...item }) => <Line key={title} title={title} {...item} />)}</ul> : <Empty>Nothing is waiting. All clear.</Empty>}
    </Panel>
  )
}

export function DashboardPage() {
  const user = useAuthStore((s) => s.user)
  const propertyId = usePropertyStore((s) => s.currentPropertyId) || undefined
  const months = lastMonths()
  const [month, setMonth] = useState(months[0])
  const [collecting, setCollecting] = useState(false)
  const [opened, setOpened] = useState(null)
  const home = useQuery({
    queryKey: ['dashboard', 'home', propertyId || '', month],
    queryFn: () => dashboardApi.home({ month, ...(propertyId ? { propertyId } : {}) }),
    placeholderData: (previous) => previous,
    refetchOnMount: 'always',
  })

  const salary = useQuery({
    queryKey: ['payroll-due', propertyId || ''],
    queryFn: () => payrollApi.due(propertyId ? { propertyId } : {}),
    enabled: can(user, PERMISSIONS.MANAGE_PAYROLL),
  })

  if (home.isLoading) return <Loading />
  if (home.isError) return <ErrorState message={home.error.message} onRetry={() => home.refetch()} />

  const data = home.data
  const { collection, expenses, dues, net, beds, tenants, complaints, bookings, employees, period } = data
  const owner = user?.role === ROLES.BUSINESS_OWNER
  const name = shortMonth(period.month)
  const before = period.running ? `${dayOnly(period.previous.from)}–${dayOnly(period.previous.to)} ${shortMonth(period.previous.month)}` : shortMonth(period.previous.month)
  const vs = (figure, upIsGood = true) => <Delta now={figure.total} before={figure.previous} label={before} upIsGood={upIsGood} />

  // The rent screen is not open to every role; others go to the residents who owe.
  const rentTo = can(user, PERMISSIONS.VIEW_DUES) ? '/rent' : '/tenants'

  const stat = {
    today: collection && { icon: Wallet, tone: 'green', label: 'Today’s collection', value: formatINR(collection.today), colorValue: true, hint: <Delta now={collection.today} before={collection.yesterday || null} label="yesterday" />, to: '/payments' },
    collection: collection && { icon: Wallet, tone: 'green', label: `Rent collected (${name})`, value: formatINR(collection.total), colorValue: true, hint: vs(collection), to: '/payments' },
    monthDues: dues && { icon: ReceiptText, tone: 'orange', label: `${name} dues`, value: formatINR(dues.month), hint: 'Still to collect for the month', to: rentTo },
    dues: dues && { icon: AlertTriangle, tone: dues.total ? 'red' : 'green', label: 'Total pending', value: formatINR(dues.total), colorValue: true, hint: <>{dues.overdue ? `${formatINR(dues.overdue)} overdue` : 'Nothing overdue'}{dues.security ? <span className="block">Rent {formatINR(dues.rent)} · security {formatINR(dues.security)}</span> : null}</>, to: rentTo },
    expenses: expenses && { icon: ChartNoAxesColumn, tone: 'purple', label: `Expenses (${name})`, value: formatINR(expenses.total), hint: <>{vs(expenses, false)}{period.running ? <span className="block">Today {formatINR(expenses.today)}</span> : null}</>, onClick: () => setOpened({ title: `Expenses in ${name}`, params: { month: period.month, ...(propertyId ? { propertyId } : {}) } }) },
    net: net && { icon: BarChart3, tone: 'blue', label: `Net income (${name})`, value: formatINR(net.total), colorValue: net.total >= 0, hint: vs(net) },
    properties: { icon: Building2, tone: 'blue', label: 'Properties', value: data.portfolio.properties, hint: `${data.portfolio.cities} ${data.portfolio.cities === 1 ? 'city' : 'cities'}`, to: '/properties' },
    rooms: beds && { icon: DoorOpen, tone: 'teal', label: 'Rooms', value: beds.rooms, hint: `On ${beds.floors} floor${beds.floors === 1 ? '' : 's'}`, to: '/rooms' },
    occupied: beds && { icon: BedDouble, tone: 'blue', label: 'Occupied beds', value: beds.occupied, hint: `${beds.occupancy}% occupancy`, to: '/rooms' },
    vacant: beds && { icon: BedDouble, tone: 'green', label: 'Vacant beds', value: beds.vacant, hint: `Out of ${beds.total} beds`, to: '/rooms' },
    tenants: tenants && { icon: Users, tone: 'blue', label: 'Residents', value: tenants.staying, hint: 'Staying now', to: '/tenants' },
    notice: tenants && { icon: LogOut, tone: 'orange', label: 'On notice', value: tenants.notice, hint: 'Moving out', to: '/tenants' },
    bookings: bookings && { icon: CalendarCheck, tone: 'teal', label: 'Open bookings', value: bookings.open, hint: 'Yet to move in', to: '/bookings' },
    complaints: complaints && { icon: MessageSquareWarning, tone: 'purple', label: 'Open complaints', value: complaints.open, hint: complaints.high ? <span className="font-semibold text-danger">{complaints.high} high priority</span> : 'None urgent', to: '/complaints' },
    employees: employees && { icon: UserCog, tone: 'orange', label: 'Employees', value: employees.active, hint: 'Active employees', to: '/employees' },
  }
  const row = (...keys) => keys.map((key) => stat[key]).filter(Boolean)
  const headline = owner ? row('collection', 'dues', 'expenses', 'net') : row('today', 'collection', 'monthDues', 'dues', 'expenses', 'tenants', 'notice', 'bookings')
  const counts = owner ? row('properties', 'rooms', 'occupied', 'vacant', 'tenants', 'employees') : row('rooms', 'vacant', 'complaints', 'employees')

  const may = (permission) => can(user, permission)
  // The things done every day with money, one tap away.
  const daily = [
    may(PERMISSIONS.COLLECT_RENT) && { label: 'Collect rent', icon: IndianRupee, tone: 'green', onClick: () => setCollecting(true), hint: dues ? `${formatINR(dues.total)} pending` : 'Cash or UPI' },
    may(PERMISSIONS.ADD_EXPENSES) && { label: 'Add expense', icon: ReceiptText, tone: 'purple', to: '/expenses/new', hint: expenses ? `Today ${formatINR(expenses.today)}` : 'Record spending' },
    may(PERMISSIONS.VERIFY_PAYMENTS) && { label: 'Verify payments', icon: BadgeCheck, tone: 'orange', to: '/payments', hint: collection?.waiting.count ? `${collection.waiting.count} waiting` : 'Nothing waiting' },
    may(PERMISSIONS.VERIFY_PAYMENTS) && { label: 'Bank matching', icon: Landmark, tone: 'blue', to: '/reconcile', hint: 'Check UPI with statement' },
    may(PERMISSIONS.VIEW_EXPENSES) && { label: 'Day book', icon: BookOpen, tone: 'teal', to: '/expenses', hint: 'Spending day by day' },
    may(PERMISSIONS.VIEW_DUES) && { label: 'Rent dues', icon: ReceiptText, tone: dues?.overdueTenants ? 'red' : 'brand', to: '/rent', hint: dues?.overdueTenants ? `${dues.overdueTenants} overdue` : 'Month by month' },
  ].filter(Boolean)
  const actions = [
    may(PERMISSIONS.MANAGE_BOOKINGS) && { label: 'New booking', icon: Plus, tone: 'brand', to: '/bookings/new' },
    may(PERMISSIONS.VIEW_ROOMS) && { label: 'Rooms & beds', icon: BedDouble, tone: 'blue', to: '/rooms' },
    (owner || may(PERMISSIONS.SEND_ANNOUNCEMENT)) && { label: 'Announce', icon: Megaphone, tone: 'orange', to: '/announcements/new' },
    owner && { label: 'Add property', icon: Building2, tone: 'teal', to: '/properties/new' },
    owner && { label: 'Add manager', icon: UserPlus, tone: 'blue', to: '/managers/new' },
    may(PERMISSIONS.MANAGE_FOOD_MENU) && { label: 'Food menu', icon: UtensilsCrossed, tone: 'orange', to: '/food-menu' },
    may(PERMISSIONS.VIEW_TENANTS) && { label: 'Residents', icon: UserRound, tone: 'purple', to: '/tenants' },
    { label: 'Reports', icon: BarChart3, tone: 'purple', to: '/reports' },
  ].filter(Boolean).slice(0, 6)

  const withMoney = data.series.length > 0
  const totals = data.properties.reduce((sum, p) => ({ occupied: sum.occupied + (p.occupied || 0), beds: sum.beds + (p.beds || 0), collection: sum.collection + (p.collection || 0), dues: sum.dues + (p.dues || 0) }), { occupied: 0, beds: 0, collection: 0, dues: 0 })

  return (
    <div className={cx('grid grid-cols-1 gap-4', home.isPlaceholderData && 'opacity-60')}>
      <ExpenseBreakdown opened={opened} onClose={() => setOpened(null)} />
      <Greeting name={user?.name?.split(' ')[0] || 'there'} subtitle={owner ? 'How your properties are doing.' : 'What’s happening at your property today.'}>
        {collection || expenses ? (
          <Select value={month} onChange={(e) => setMonth(e.target.value)} aria-label="Month shown" className="!w-full sm:!w-52">
            {months.map((m) => <option key={m} value={m}>{monthLabel(m)}</option>)}
          </Select>
        ) : <span className="text-sm text-ink-600">{formatDate(data.today)}</span>}
      </Greeting>

      {/* A phone's own look: the same figures as one dynamic gradient card. */}
      {collection || dues || beds ? (
        <section aria-label="Summary" className="hero-gradient relative overflow-hidden rounded-3xl border border-[#d9bc6a]/30 p-5 text-white shadow-[0_18px_42px_-8px_rgba(16,27,69,.46)] sm:hidden">
          <div className="pointer-events-none absolute -right-12 -top-12 h-40 w-40 rounded-full bg-[#7aa0ff]/25 blur-2xl" aria-hidden="true" />
          <div className="pointer-events-none absolute -bottom-10 -left-10 h-32 w-32 rounded-full bg-[#e5c976]/15 blur-2xl" aria-hidden="true" />
          <div className="relative flex items-start justify-between gap-3">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#d7defa]/80">{collection ? `Rent collected · ${monthLabel(period.month)}` : `${name} at a glance`}</p>
              <p className="mt-1 font-display text-4xl font-semibold tabular text-white">{collection ? formatINR(collection.total) : beds ? `${beds.occupancy}%` : formatINR(dues?.total || 0)}</p>
            </div>
            {may(PERMISSIONS.COLLECT_RENT) ? <button type="button" onClick={() => setCollecting(true)} className="inline-flex h-11 shrink-0 items-center gap-1.5 rounded-full bg-white px-4 text-sm font-bold text-navy-900 shadow-[0_4px_14px_rgba(0,0,0,.22)] transition active:scale-95"><Plus size={16} aria-hidden="true" /> Collect</button> : null}
          </div>
          <dl className="relative mt-4 grid grid-cols-3 gap-2 border-t border-white/12 pt-3">
            {[
              dues && ['Pending', formatINR(dues.total)],
              net ? [`Net income`, formatINR(net.total)] : collection ? ['Today', formatINR(collection.today)] : null,
              beds && ['Occupancy', `${beds.occupancy}%`],
            ].filter(Boolean).map(([label, value]) => (
              <div key={label} className="min-w-0"><dt className="truncate text-[10px] font-semibold uppercase tracking-[0.12em] text-white/60">{label}</dt><dd className="mt-0.5 truncate text-base font-bold tabular text-white">{value}</dd></div>
            ))}
          </dl>
        </section>
      ) : null}

      {daily.length ? (
        <Panel title="Daily accounts">
          {/* One sideways row that never ends: each action is a tile about 148 px wide. */}
          <EndlessRow
            items={daily.map(({ label, icon, tone, to, onClick, hint }) => ({
              key: label,
              render: (extra) => {
                const body = (
                  <>
                    <IconCircle icon={icon} tone={tone} className="!h-12 !w-12" />
                    <span className="min-w-0 text-center"><span className="block text-xs font-bold leading-tight text-ink-950">{label}</span></span>
                  </>
                )
                const shape = 'pressable flex h-full w-full flex-col items-center gap-2 rounded-2xl border border-line p-3 text-center hover:border-brand focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand/30'
                return to ? <Link to={to} className={shape} {...extra}>{body}</Link> : <button type="button" onClick={onClick} className={shape} {...extra}>{body}</button>
              },
            }))}
          />
        </Panel>
      ) : null}

      {/* Friendly step-by-step setup guide when a property is brand new */}
      {owner && ((beds?.rooms || 0) === 0 || (tenants?.staying || 0) === 0) ? (
        <Panel title="Getting started · 3 easy steps">
          <div className="grid gap-2.5 sm:grid-cols-3">
            {[
              {
                step: '1. Map rooms & beds',
                hint: 'Add floors, rooms and beds on the floor map.',
                done: (beds?.total || 0) > 0,
                to: '/rooms',
              },
              {
                step: '2. Set prices & UPI',
                hint: 'Add monthly rent, deposit, and payment details.',
                done: false,
                to: '/pricing',
              },
              {
                step: '3. Add residents',
                hint: 'Tap any vacant bed to add an existing resident or booking.',
                done: (tenants?.staying || 0) > 0,
                to: '/rooms',
              },
            ].map((item) => (
              <Link
                key={item.step}
                to={item.to}
                className="pressable flex items-start gap-3 rounded-2xl border border-line bg-paper/50 p-3.5 hover:border-brand/45 hover:bg-brand-soft/30"
              >
                {item.done ? (
                  <CheckCircle2 size={20} className="mt-0.5 shrink-0 text-success" aria-hidden="true" />
                ) : (
                  <Circle size={20} className="mt-0.5 shrink-0 text-brand" aria-hidden="true" />
                )}
                <span className="min-w-0">
                  <span className="block text-sm font-bold text-ink-950">{item.step}</span>
                  <span className="mt-0.5 block text-xs leading-snug text-ink-600">{item.hint}</span>
                </span>
              </Link>
            ))}
          </div>
        </Panel>
      ) : null}
      <CollectRent open={collecting} onClose={() => setCollecting(false)} />

      {headline.length ? <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">{headline.map((s) => <Stat key={s.label} {...s} />)}</div> : null}
      {counts.length ? <div className={cx('grid grid-cols-2 gap-3', owner ? 'md:grid-cols-3 2xl:grid-cols-6' : 'xl:grid-cols-4')}>{counts.map((s) => <Stat key={s.label} {...s} />)}</div> : null}

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        {withMoney ? (
          <Panel title={`Money in and out · ${monthLabel(period.month)}`} className="xl:col-span-6">
            <Suspense fallback={<Skeleton className="h-56 rounded-xl sm:h-64" />}>
              <LazyMoneyChart series={data.series} />
            </Suspense>
          </Panel>
        ) : null}
        {beds ? (
          <Panel title="Occupancy" to="/rooms" linkLabel="Rooms & beds" className={withMoney ? 'xl:col-span-3' : 'xl:col-span-5'}>
            <Suspense fallback={<Skeleton className="h-40 rounded-xl" />}>
              <LazyBedDonut beds={beds} />
            </Suspense>
          </Panel>
        ) : null}
        {collection && expenses ? (
          <Panel title={`${name} so far`} className="xl:col-span-3">
            <MoneyCompare collection={collection.total} expenses={expenses.total} />
          </Panel>
        ) : null}
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 xl:grid-cols-12">
        {collection ? (
          <Panel title="Recent collections" to="/payments" className="xl:col-span-4">
            {data.recentCollections.length ? (
              <ul>{data.recentCollections.map((p) => <Line key={p._id} to={`/payments/${p._id}`} avatar={p.tenant.name} tone="green" title={p.tenant.name} sub={[formatDate(p.date), p.tenant.place || p.property].filter(Boolean).join(' · ')} value={formatINR(p.amount)} valueClass="text-success" badge={METHOD[p.method] || p.method} badgeTone="success" />)}</ul>
            ) : <Empty>No collections in this month yet.</Empty>}
          </Panel>
        ) : null}
        {dues ? (
          <Panel title="Top dues" to={rentTo} className="xl:col-span-4">
            {data.topDues.length ? (
              <ul>{data.topDues.map((d) => <Line key={d.tenant._id} to={`/tenants/${d.tenant._id}`} avatar={d.tenant.name} tone="red" title={d.tenant.name} sub={[d.tenant.place || d.property, d.security === d.amount ? 'security still to come' : `since ${formatDate(d.since)}`, d.security && d.security !== d.amount ? `incl. ${formatINR(d.security)} security` : null].filter(Boolean).join(' · ')} value={formatINR(d.amount)} badge={d.overdue ? 'Overdue' : 'Due'} badgeTone={d.overdue ? 'danger' : 'warning'} />)}</ul>
            ) : <Empty>Nothing is pending.</Empty>}
          </Panel>
        ) : null}
        <div className="grid grid-cols-1 content-start gap-4 lg:col-span-2 xl:col-span-4">
          <Alerts data={data} rentTo={rentTo} salary={salary.data} />
          <QuickActions items={actions} />
        </div>
      </div>

      {data.properties.length > 1 || owner ? (
        <Panel title="Property summary" to="/properties">
          {data.properties.length ? (
            <>
            {/* On a phone each property is a short block instead of a wide table. */}
            <ul className="sm:hidden">
              {data.properties.map((p) => (
                <Line key={p._id} to={`/properties/${p._id}`} title={p.name}
                  sub={[p.beds != null ? `${Math.round(p.occupancy)}% full (${p.occupied}/${p.beds})` : p.city, p.collection != null ? `collected ${formatINR(p.collection)}` : null].filter(Boolean).join(' · ')}
                  value={p.dues != null ? formatINR(p.dues) : undefined} valueClass="text-danger" badge={p.dues ? 'Dues' : undefined} badgeTone="danger" />
              ))}
            </ul>
            <div className="hidden overflow-x-auto sm:block">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-line text-left text-xs text-ink-600">
                    <th className="py-2 pr-3 font-semibold">Property</th>
                    {beds ? <th className="py-2 pr-3 font-semibold">Occupancy</th> : null}
                    {collection ? <th className="py-2 pr-3 text-right font-semibold">Rent collected ({name})</th> : null}
                    {dues ? <th className="py-2 text-right font-semibold">Dues</th> : null}
                  </tr>
                </thead>
                <tbody>
                  {data.properties.map((p) => (
                    <tr key={p._id} className="border-b border-line transition-colors hover:bg-ink-50/70">
                      <td className="py-2.5 pr-3"><Link to={`/properties/${p._id}`} className="block min-w-[130px] font-semibold text-ink-950 hover:text-brand">{p.name}</Link><span className="text-xs text-ink-600">{p.city}</span></td>
                      {beds ? <td className="py-2.5 pr-3">{p.beds != null ? <div className="w-24"><span className="tabular text-sm font-semibold">{Math.round(p.occupancy)}%</span> <span className="text-xs text-ink-500">{p.occupied}/{p.beds}</span><div className="mt-1 h-1.5 overflow-hidden rounded-full bg-ink-100" aria-hidden="true"><div className="h-full rounded-full bg-success" style={{ width: `${p.occupancy}%` }} /></div></div> : '—'}</td> : null}
                      {collection ? <td className="tabular py-2.5 pr-3 text-right">{p.collection != null ? formatINR(p.collection) : '—'}</td> : null}
                      {dues ? <td className="tabular py-2.5 text-right font-semibold text-danger">{p.dues != null ? formatINR(p.dues) : '—'}</td> : null}
                    </tr>
                  ))}
                </tbody>
                {data.properties.length > 1 ? (
                  <tfoot>
                    <tr className="font-bold text-ink-950">
                      <td className="py-2.5 pr-3">All properties</td>
                      {beds ? <td className="tabular py-2.5 pr-3">{totals.beds ? Math.round((totals.occupied / totals.beds) * 100) : 0}%</td> : null}
                      {collection ? <td className="tabular py-2.5 pr-3 text-right">{formatINR(totals.collection)}</td> : null}
                      {dues ? <td className="tabular py-2.5 text-right text-danger">{formatINR(totals.dues)}</td> : null}
                    </tr>
                  </tfoot>
                ) : null}
              </table>
            </div>
            </>
          ) : <Empty>Add a property to see it here.</Empty>}
        </Panel>
      ) : null}

      {data.announcement ? (
        <Link to="/announcements" className="block">
          <Card className="flex flex-wrap items-center gap-x-4 gap-y-1 border-brand/30 bg-brand-soft p-4 transition hover:border-brand/55 hover:shadow-md">
            <Megaphone size={20} className="text-brand" aria-hidden="true" />
            <span className="text-sm font-bold text-ink-950">Latest announcement</span>
            <span className="min-w-0 flex-1 basis-60 truncate text-sm text-ink-700">{data.announcement.title}: {data.announcement.message}</span>
            <span className="text-xs font-semibold text-brand">View all →</span>
          </Card>
        </Link>
      ) : null}
    </div>
  )
}
