import { useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, BedDouble, Building2, DoorOpen, IndianRupee, MapPin, MessageSquareWarning, Pencil, Users, Wallet, Plus } from 'lucide-react'
import { employeeApi, propertyApi, tenantApi } from '../../services/apis'
import { Button, Card, EmptyState, ErrorState, Input, PageHeader, StatusBadge, TableSkeleton, Tabs } from '../../components/ui'
import { Avatar, Bar, CardGrid, ContactButtons, Figure, ProfileCard } from '../../components/cards/ProfileCard'
import { Empty, Line, Panel, Stat } from '../../components/dashboard/parts'
import { ConfirmDialog } from '../../components/modals/Modal'
import { RoomMap } from '../inventory/RoomMap'
import { TenantCards } from '../people/TenantCards'
import { toast } from '../../store/toastStore'
import { useAuthStore } from '../../store/authStore'
import { can } from '../../config/authz'
import { PERMISSIONS, ROLES } from '../../config/permissions'
import { formatDate, formatINR } from '../../utils/format'
import { asArray } from '../../utils/collections'
import { useKept } from '../../utils/useKept'

const TYPE = { PG: 'PG', HOSTEL: 'Hostel', HOTEL: 'Hotel', FLAT: 'Flat', OTHER: 'Other' }
const useCards = () => useQuery({ queryKey: ['properties', 'cards'], queryFn: propertyApi.cards, refetchOnMount: 'always' })
const isOwner = (user) => [ROLES.BUSINESS_OWNER, ROLES.LANDLORD].includes(user?.role)

export function PropertyListPage() {
  const user = useAuthStore((s) => s.user)
  const [search, setSearch] = useKept('search', '')
  const query = useCards()
  const q = search.trim().toLowerCase()
  const rows = asArray(query.data).filter((p) => !q || [p.name, p.city, p.address, p.type].join(' ').toLowerCase().includes(q))

  return (
    <div>
      <PageHeader title="Properties" description="Your hostels and PGs. Open one to see its rooms, residents and team." actions={isOwner(user) ? <Link to="/properties/new"><Button><Plus size={16} aria-hidden="true" /> Add property</Button></Link> : null} />
      <div className="mb-4 max-w-sm"><Input type="search" placeholder="Search name or city…" aria-label="Search properties" value={search} onChange={(e) => setSearch(e.target.value)} /></div>
      {query.isLoading ? <TableSkeleton rows={4} /> : null}
      {query.isError ? <ErrorState message={query.error.message} onRetry={query.refetch} /> : null}
      {query.data && !rows.length ? <EmptyState title="No properties found" description="Change the search or the filter, or add a property." /> : null}
      <CardGrid>
        {rows.map((p) => (
          <li key={p._id} className="min-w-0">
            <ProfileCard to={`/properties/${p._id}`} label={`Open ${p.name}`}>
              <div className="flex gap-3">
                <Avatar name={p.name} icon={Building2} />
                <div className="min-w-0 flex-1">
                  <h3 className="line-clamp-2 break-words font-display text-lg font-bold leading-snug text-ink-950">{p.name}</h3>
                  <p className="truncate text-sm text-ink-600"><MapPin size={13} className="mr-1 inline" aria-hidden="true" />{[p.city, p.state].filter(Boolean).join(', ')}</p>
                  <p className="text-xs text-ink-500">{TYPE[p.type] || p.type} · {p.rooms} rooms on {p.floors} floor{p.floors === 1 ? '' : 's'}</p>
                </div>
              </div>
              {p.beds != null ? (
                <div>
                  <p className="mb-1 flex justify-between text-sm"><span className="font-semibold text-ink-950">{Math.round(p.occupancy)}% full</span><span className="text-ink-600">{p.occupied} of {p.beds} beds · <strong className="text-success">{p.vacant} free</strong></span></p>
                  <Bar percent={p.occupancy} />
                </div>
              ) : null}
              <dl className="grid grid-cols-3 gap-3">
                <Figure label="Residents">{p.residents}</Figure>
                {p.collection != null ? <Figure label="This month"><span className="text-success">{formatINR(p.collection)}</span></Figure> : null}
                {p.dues != null ? <Figure label="Pending"><span className={p.dues ? 'text-danger' : ''}>{formatINR(p.dues)}</span></Figure> : null}
                <Figure label="Complaints">{p.openComplaints}</Figure>
                <Figure label="Employees">{p.employees ?? 0}</Figure>
              </dl>
              <p className="truncate border-t border-line pt-3 text-sm text-ink-600">{p.managers.length ? <>Manager: <strong className="text-ink-950">{p.managers.map((m) => m.name).join(', ')}</strong></> : 'No manager assigned'}</p>
            </ProfileCard>
          </li>
        ))}
      </CardGrid>
    </div>
  )
}

export function PropertyDetailPage() {
  const { propertyId } = useParams()
  const user = useAuthStore((s) => s.user)
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const qc = useQueryClient()
  const [tab, setTab] = useState(() => (['residents', 'rooms', 'left', 'details'].includes(searchParams.get('tab')) ? searchParams.get('tab') : 'residents'))
  const [confirm, setConfirm] = useState(false)
  const cards = useCards()
  const p = asArray(cards.data).find((row) => row._id === propertyId)
  const tenants = useQuery({ queryKey: ['tenants', 'cards', { propertyId, status: 'ALL' }], queryFn: () => tenantApi.cards({ propertyId, status: 'ALL' }), enabled: can(user, PERMISSIONS.VIEW_TENANTS) })
  const employees = useQuery({ queryKey: ['employees', { propertyId, status: 'ACTIVE' }], queryFn: () => employeeApi.list({ propertyId, status: 'ACTIVE' }), enabled: can(user, PERMISSIONS.VIEW_STAFF) })
  const deactivate = useMutation({
    mutationFn: () => propertyApi.deactivate(propertyId),
    onSuccess: () => { toast.success('Property deactivated.'); qc.invalidateQueries({ queryKey: ['properties'] }); navigate('/properties') },
    onError: (e) => toast.error(e.message),
  })

  if (cards.isLoading) return <TableSkeleton rows={5} />
  if (cards.isError) return <ErrorState message={cards.error.message} onRetry={cards.refetch} />
  if (!p) return <EmptyState title="Property not found" description="It may be inactive, or you may not have access to it." />

  const living = asArray(tenants.data).filter((t) => t.status !== 'LEFT')

  return (
    <div className="grid grid-cols-1 gap-4">
      <Card className="flex flex-wrap items-center gap-4 p-4 sm:p-5">
        <Avatar name={p.name} icon={Building2} className="sm:h-20 sm:w-20" />
        <div className="min-w-0 flex-1 basis-56">
          <h1 className="font-display text-2xl font-bold text-ink-950">{p.name}</h1>
          <p className="text-sm text-ink-600">{[p.address, p.city, p.state, p.pincode].filter(Boolean).join(', ')}</p>
          <p className="mt-1 text-xs text-ink-500">{TYPE[p.type] || p.type} · {p.rooms} rooms on {p.floors} floor{p.floors === 1 ? '' : 's'}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([p.name, p.address, p.city].join(', '))}`} target="_blank" rel="noreferrer"><Button variant="secondary"><MapPin size={15} /> Map</Button></a>
          {isOwner(user) ? <Link to={`/properties/${propertyId}/edit`}><Button variant="secondary"><Pencil size={15} /> Edit</Button></Link> : null}
          {isOwner(user) ? <Button variant="ghost" className="text-danger" onClick={() => setConfirm(true)}>Deactivate</Button> : null}
        </div>
      </Card>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 2xl:grid-cols-6">
        {p.beds != null ? <Stat icon={BedDouble} tone="blue" label="Occupancy" value={`${Math.round(p.occupancy)}%`} hint={`${p.occupied} of ${p.beds} beds`} /> : null}
        {p.beds != null ? <Stat icon={DoorOpen} tone="green" label="Free beds" value={p.vacant} hint="Can be booked" /> : null}
        <Stat icon={Users} tone="purple" label="Residents" value={p.residents} hint="Staying now" />
        {p.collection != null ? <Stat icon={Wallet} tone="green" label="Collected" value={formatINR(p.collection)} hint="This month" colorValue /> : null}
        {p.dues != null ? <Stat icon={AlertTriangle} tone="red" label="Pending" value={formatINR(p.dues)} hint={p.duesSecurity ? `Includes ${formatINR(p.duesSecurity)} security` : 'Still to collect'} colorValue={p.dues > 0} /> : null}
        <Stat icon={MessageSquareWarning} tone="orange" label="Complaints" value={p.openComplaints} hint="Open" to="/complaints" />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Panel title="Managers" to={isOwner(user) ? '/managers' : undefined}>
          {p.managers.length ? (
            <ul className="grid gap-3">{p.managers.map((m) => (
              <li key={m._id} className="flex flex-wrap items-center gap-3">
                <Avatar name={m.name} className="!h-12 !w-12 !text-sm" />
                <div className="min-w-0 flex-1 basis-40">{isOwner(user) ? <Link to={`/managers/${m._id}`} className="font-semibold text-ink-950 hover:text-brand">{m.name}</Link> : <p className="font-semibold text-ink-950">{m.name}</p>}<p className="text-sm text-ink-600">{m.phone}</p></div>
                <ContactButtons phone={m.phone} />
              </li>
            ))}</ul>
          ) : <Empty>No manager assigned yet.</Empty>}
        </Panel>
        <Panel title="Employees" to={can(user, PERMISSIONS.VIEW_STAFF) ? '/employees' : undefined}>
          {asArray(employees.data, 'employees').length ? (
            <ul>{asArray(employees.data, 'employees').slice(0, 6).map((e) => <Line key={e._id} to={`/employees/${e._id}`} avatar={e.name} tone="orange" title={e.name} sub={[e.designation, e.phone].filter(Boolean).join(' · ')} />)}</ul>
          ) : <Empty>No employees added yet.</Empty>}
        </Panel>
      </div>

      <Tabs value={tab} onChange={setTab} tabs={[{ id: 'residents', label: `Residents (${living.length})` }, { id: 'rooms', label: 'Rooms & beds' }, { id: 'left', label: 'Moved out' }, { id: 'details', label: 'Details' }]} />
      {tab === 'residents' ? <TenantCards query={tenants} rows={living} /> : null}
      {tab === 'left' ? <TenantCards query={tenants} rows={asArray(tenants.data).filter((t) => t.status === 'LEFT')} /> : null}
      {tab === 'rooms' ? <RoomMap propertyId={propertyId} /> : null}
      {tab === 'details' ? (
        <Card className="p-5">
          <dl className="grid gap-4 sm:grid-cols-2">
            {[['Name', p.name], ['Type', TYPE[p.type] || p.type], ['Address', p.address], ['City', p.city], ['State', p.state], ['Pincode', p.pincode]].map(([label, value]) => <Figure key={label} label={label}>{value || '—'}</Figure>)}
          </dl>
          <p className="mt-4 text-sm text-ink-600">Rent and money for this property are on the home screen: choose it in the workspace box in the menu.</p>
        </Card>
      ) : null}

      <ConfirmDialog open={confirm} title="Deactivate this property?" description="It will no longer appear in the active list." danger confirmLabel="Deactivate" loading={deactivate.isPending} onClose={() => setConfirm(false)} onConfirm={() => deactivate.mutate()} />
    </div>
  )
}
