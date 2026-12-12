import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link } from 'react-router-dom'
import { useMutation, useQuery } from '@tanstack/react-query'
import { AlertTriangle, Pencil, Phone, Plus, Search, Trash2, X } from 'lucide-react'
import { bedApi, roomApi } from '../../services/apis'
import { AddBedModal, AddFloorModal, AddRoomModal, EditRoomModal, floorName, useRefreshRooms } from './RoomMapForms'
import { toast } from '../../store/toastStore'
import { Button, Card, EmptyState, ErrorState, Input, TableSkeleton } from '../../components/ui'
import { Modal } from '../../components/modals/Modal'
import { ShiftRoomModal } from '../../components/money/ShiftRoomModal'
import { AddResidentModal } from '../../components/people/AddResidentModal'
import { useAuthStore } from '../../store/authStore'
import { can } from '../../config/authz'
import { PERMISSIONS } from '../../config/permissions'
import { cx, formatDate, formatINR } from '../../utils/format'
import { asArray } from '../../utils/collections'

// One colour per bed state. Occupied is quiet slate and vacant glows royal blue, so free beds stand out immediately.
export const BED_STATES = {
  VACANT: {
    label: 'Vacant',
    bar: 'bg-brand',
    pill: 'bg-brand shadow-[0_0_10px_rgba(65,105,225,.55)]',
    text: 'text-brand',
    badge: 'bg-brand-soft text-brand border border-brand/25',
  },
  VACATING: {
    label: 'Vacating',
    bar: 'bg-violet-500',
    pill: 'bg-violet-500 shadow-[0_0_8px_rgba(139,92,246,.5)]',
    text: 'text-violet-600 dark:text-violet-400',
    badge: 'bg-violet-500/12 text-violet-700 dark:text-violet-300 border border-violet-500/25',
  },
  BOOKED: {
    label: 'Booked',
    bar: 'bg-teal-600',
    pill: 'bg-teal-600',
    text: 'text-teal-700 dark:text-teal-400',
    badge: 'bg-teal-500/12 text-teal-700 dark:text-teal-300 border border-teal-500/25',
  },
  OCCUPIED: {
    label: 'Occupied',
    bar: 'bg-ink-300',
    pill: 'bg-ink-300',
    text: 'text-ink-600',
    badge: 'bg-ink-100 text-ink-700 border border-line',
  },
  MAINTENANCE: {
    label: 'Maintenance',
    bar: 'bg-amber-500',
    pill: 'bg-amber-500',
    text: 'text-warning',
    badge: 'bg-warning-bg text-warning border border-amber-500/25',
  },
  INACTIVE: {
    label: 'Inactive',
    bar: 'bg-ink-400',
    pill: 'border border-dashed border-ink-400 bg-transparent',
    text: 'text-ink-500',
    badge: 'bg-ink-50 text-ink-500 border border-dashed border-ink-300',
  },
}
const TYPE = { SINGLE: 'Single', DOUBLE: 'Twin', TRIPLE: 'Triple', DORMITORY: 'Dormitory' }
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`

const countStates = (beds) => beds.reduce((sum, b) => ({ ...sum, [b.state]: (sum[b.state] || 0) + 1 }), {})

// The few words under a room's beds, most useful first.
const roomStatus = (room) => {
  if (!room.beds.length) return { text: 'No beds', tone: 'INACTIVE' }
  const n = countStates(room.beds)
  for (const [state, word] of [['VACANT', 'vacant'], ['VACATING', 'vacating'], ['BOOKED', 'booked'], ['MAINTENANCE', 'repair'], ['INACTIVE', 'inactive']]) {
    if (n[state]) return { text: n[state] === room.beds.length && state !== 'VACANT' ? BED_STATES[state].label : `${n[state]} ${word}`, tone: state }
  }
  return { text: 'Full', tone: 'OCCUPIED' }
}

const TILE = {
  VACANT: 'border-brand/55 bg-brand-soft/80 hover:border-brand',
  VACATING: 'border-violet-500/45 bg-violet-500/10 hover:border-violet-500',
  BOOKED: 'border-teal-600/45 bg-teal-600/10 hover:border-teal-600',
  MAINTENANCE: 'border-amber-500/55 bg-amber-500/10 hover:border-amber-500',
  INACTIVE: 'border-dashed border-ink-300 bg-transparent opacity-70',
  OCCUPIED: 'border-line bg-card hover:border-ink-300',
}

// One line saying who or what is on a bed.
const bedLine = (bed) => {
  if (bed.state === 'VACATING') return `${bed.resident?.name || 'Resident'} · vacant from ${bed.vacantFrom ? formatDate(bed.vacantFrom) : 'date not set'}${bed.booked ? ' · already booked' : ''}`
  if (bed.state === 'BOOKED') return bed.booking ? `${bed.booking.name} · moving in ${formatDate(bed.booking.moveInDate)}` : 'Held for a booking'
  if (bed.state === 'OCCUPIED') return bed.resident?.name || 'Occupied'
  if (bed.state === 'VACANT') return 'Free now'
  return BED_STATES[bed.state].label
}

function Tooltip({ tip }) {
  if (!tip) return null
  const { room, rect } = tip
  const width = 280
  const left = Math.min(Math.max(8, rect.left + rect.width / 2 - width / 2), window.innerWidth - width - 8)
  const below = rect.bottom + 260 < window.innerHeight || rect.top < 260
  return createPortal(
    <div role="tooltip" id="room-tip" className="pointer-events-none fixed z-40 rounded-2xl border border-line bg-paper p-3 text-sm shadow-[0_18px_50px_rgba(11,16,32,.28)]" style={{ width, left, ...(below ? { top: rect.bottom + 8 } : { bottom: window.innerHeight - rect.top + 8 }) }}>
      <p className="font-semibold text-ink-950">Room {room.roomNumber} <span className="font-normal text-ink-600">· {TYPE[room.type] || room.type} · {floorName(room.floor)}</span></p>
      <ul className="mt-2 grid gap-1.5">
        {room.beds.slice(0, 8).map((bed) => (
          <li key={bed._id} className="flex items-start gap-2">
            <span className={cx('mt-1 h-3 w-2.5 shrink-0 rounded-[3px]', BED_STATES[bed.state].pill)} />
            <span className="min-w-0 text-ink-700"><strong className="text-ink-950">Bed {bed.bedNumber}</strong> · <span className={BED_STATES[bed.state].text}>{BED_STATES[bed.state].label}</span><span className="block truncate text-xs text-ink-500">{bedLine(bed)}{bed.pending ? ` · due ${formatINR(bed.pending)}` : ''}</span></span>
          </li>
        ))}
      </ul>
      {room.beds.length > 8 ? <p className="mt-1 text-xs text-ink-500">and {room.beds.length - 8} more</p> : null}
      {!room.beds.length ? <p className="mt-2 text-ink-500">No beds added yet.</p> : null}
      <p className="mt-2 text-xs text-ink-500">Click for details</p>
    </div>,
    document.body
  )
}

function RoomTile({ room, onOpen, onTip }) {
  const status = roomStatus(room)
  const canHover = typeof window !== 'undefined' && window.matchMedia?.('(hover: hover)').matches
  const show = (event) => {
    if (canHover) onTip({ room, rect: event.currentTarget.getBoundingClientRect() })
  }
  const hide = () => onTip(null)
  const summary = Object.entries(countStates(room.beds)).map(([state, n]) => `${n} ${BED_STATES[state].label.toLowerCase()}`).join(', ')

  return (
    <button
      type="button"
      onClick={() => { hide(); onOpen(room) }}
      onMouseEnter={show}
      onMouseLeave={hide}
      onFocus={show}
      onBlur={hide}
      aria-label={`Room ${room.roomNumber}, ${plural(room.beds.length, 'bed')}: ${summary || 'none'}`}
      className={cx(
        'group flex aspect-square min-w-0 flex-col justify-between rounded-2xl border p-2.5 text-left transition duration-200 hover:-translate-y-0.5 hover:shadow-lg active:scale-[0.98] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand/30',
        TILE[status.tone]
      )}
    >
      <span className="flex items-start justify-between gap-1">
        <span className="min-w-0">
          <span className="block truncate font-display text-base font-semibold leading-tight text-ink-950">{room.roomNumber}</span>
          <span className="block truncate text-[10px] font-medium text-ink-500">{TYPE[room.type] || `${room.beds.length}B`}</span>
        </span>
        <span className="flex shrink-0 items-center gap-1 rounded-md bg-ink-50/80 px-1.5 py-0.5 text-[10px] font-semibold text-ink-600">
          {room.missingBeds ? <AlertTriangle size={11} className="text-warning" aria-label="Beds are missing" /> : null}
          {room.beds.length}
        </span>
      </span>
      <span className="flex flex-wrap items-center justify-center gap-1.5" aria-hidden="true">
        {room.beds.slice(0, 8).map((bed) => (
          <span
            key={bed._id}
            className={cx(
              'relative h-5 w-3.5 rounded-[5px] transition-transform duration-150 group-hover:scale-105',
              bed.state !== 'INACTIVE' && 'after:absolute after:inset-x-0.5 after:top-0.5 after:h-1 after:rounded-[2px] after:bg-white/35',
              BED_STATES[bed.state].pill
            )}
          />
        ))}
        {room.beds.length > 8 ? <span className="text-[11px] font-semibold text-ink-500">+{room.beds.length - 8}</span> : null}
      </span>
      <span className={cx('mx-auto max-w-full truncate rounded-full px-2 py-0.5 text-center text-[10.5px] font-semibold leading-tight', BED_STATES[status.tone].badge)}>
        {status.text}
      </span>
    </button>
  )
}

// Someone is on the bed, or waiting for it.
const taken = (bed) => bed.booked || ['OCCUPIED', 'VACATING', 'BOOKED'].includes(bed.state)

function RoomModal({ selection, onClose, onAddBed, onBedDeleted, onEdit, onAddResident }) {
  const user = useAuthStore((s) => s.user)
  const refresh = useRefreshRooms()
  const [shifting, setShifting] = useState(null)
  const fill = useMutation({
    mutationFn: (room) => bedApi.fillRoom(room._id),
    onSuccess: (data) => { toast.success(`Added ${plural(data.added.length, 'bed')}: ${data.added.join(', ')}.`); onClose(); refresh() },
    onError: (e) => toast.error(e.message),
  })
  const dropBed = useMutation({
    mutationFn: (bed) => bedApi.remove(bed._id),
    onSuccess: (_data, bed) => { toast.success(`Bed ${bed.bedNumber} deleted.`); onBedDeleted(bed._id); refresh() },
    onError: (e) => toast.error(e.message),
  })
  const dropRoom = useMutation({
    mutationFn: (room) => roomApi.remove(room._id),
    onSuccess: (_data, room) => { toast.success(`Room ${room.roomNumber} deleted.`); onClose(); refresh() },
    onError: (e) => toast.error(e.message),
  })
  if (!selection) return null
  const { room, property } = selection
  const bookLink = (bed) => `/bookings/new?${new URLSearchParams({ propertyId: property._id, roomId: room._id, bedId: bed._id, ...(bed.vacantFrom ? { date: bed.vacantFrom } : {}) })}`

  return (
    <Modal open wide title={`Room ${room.roomNumber}`} onClose={onClose} footer={<><Button variant="secondary" onClick={onClose}>Close</Button>{property.canEditRooms ? <Button variant="secondary" onClick={() => onEdit(room)}><Pencil size={15} /> Edit room</Button> : null}<Link to={`/rooms/${room._id}`}><Button>Open room</Button></Link></>}>
      <p className="mb-4 text-sm text-ink-600">{property.name} · {floorName(room.floor)} · {TYPE[room.type] || room.type} · capacity {room.capacity}{room.status !== 'ACTIVE' ? ` · room ${room.status.toLowerCase()}` : ''}</p>
      {room.missingBeds ? (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-warning/50 p-3 text-sm text-warning" role="alert">
          <p className="flex items-center gap-2"><AlertTriangle size={16} /> Capacity {room.capacity}, only {plural(room.beds.length, 'bed')}. A free bed that is not added can never be booked.</p>
          {property.canAddRooms ? <Button size="sm" loading={fill.isPending} onClick={() => fill.mutate(room)}>Add missing {room.missingBeds === 1 ? 'bed' : 'beds'}</Button> : null}
        </div>
      ) : null}
      <ul className="grid gap-3">
        {room.beds.map((bed) => (
          <li
            key={bed._id}
            className={cx(
              'relative grid gap-2.5 overflow-hidden rounded-2xl border p-4 pl-5 transition',
              TILE[bed.state] || 'border-line bg-card'
            )}
          >
            <span className={cx('absolute inset-y-0 left-0 w-1.5', BED_STATES[bed.state].bar)} aria-hidden="true" />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="flex items-center gap-2 font-semibold text-ink-950">
                <span className={cx('h-4 w-3 rounded-[4px]', BED_STATES[bed.state].pill)} />
                Bed {bed.bedNumber}
              </p>
              <span className={cx('rounded-full px-2.5 py-0.5 text-xs font-semibold', BED_STATES[bed.state].badge)}>
                {BED_STATES[bed.state].label}
              </span>
            </div>
            <p className="text-sm font-medium text-ink-800">{bedLine(bed)}</p>
            {bed.resident ? (
              <p className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-ink-600 sm:text-sm">
                {bed.resident.phone ? (
                  <a href={`tel:${bed.resident.phone}`} className="inline-flex items-center gap-1 font-medium text-brand hover:underline">
                    <Phone size={12} aria-hidden="true" />
                    {bed.resident.phone}
                  </a>
                ) : null}
                <span>· since {formatDate(bed.resident.moveInDate)}</span>
                {bed.monthlyRent != null ? <span>· rent {formatINR(bed.monthlyRent)}</span> : null}
                {bed.pending != null ? (
                  bed.pending ? <strong className="text-danger">· due {formatINR(bed.pending)}</strong> : <span className="text-success">· nothing due</span>
                ) : null}
              </p>
            ) : null}
            {bed.booking && bed.state === 'VACATING' ? <p className="text-sm text-info">Booked by {bed.booking.name} for {formatDate(bed.booking.moveInDate)}</p> : null}
            <div className="flex flex-wrap gap-2 pt-0.5">
              {bed.resident ? <Link to={`/tenants/${bed.resident._id}`}><Button size="sm" variant="secondary">View resident</Button></Link> : null}
              {bed.resident && ['OCCUPIED', 'VACATING'].includes(bed.state) && can(user, PERMISSIONS.EDIT_ALLOCATIONS) ? <Button size="sm" variant="secondary" onClick={() => setShifting({ tenant: bed.resident, bedId: bed._id })}>Shift bed</Button> : null}
              {bed.booking ? <Link to={`/bookings/${bed.booking._id}`}><Button size="sm" variant="secondary">Open booking</Button></Link> : null}
              {bed.state === 'VACANT' && !bed.booked && room.status === 'ACTIVE' && property.canAddResidents ? (
                <Button size="sm" onClick={() => onAddResident(bed)}>
                  Add resident
                </Button>
              ) : null}
              {bed.bookable && can(user, PERMISSIONS.MANAGE_BOOKINGS) ? <Link to={bookLink(bed)}><Button size="sm" variant={bed.state === 'VACANT' && property.canAddResidents ? 'secondary' : 'primary'}>{bed.state === 'VACATING' ? 'Book from that date' : 'Book / Move in'}</Button></Link> : null}
              {can(user, PERMISSIONS.EDIT_ROOMS) ? <Link to={`/beds/${bed._id}`}><Button size="sm" variant="ghost">Bed settings</Button></Link> : null}
              {property.canRemoveRooms && !taken(bed) ? <Button size="sm" variant="ghost" className="text-danger" disabled={dropBed.isPending} onClick={() => { if (window.confirm(`Delete bed ${bed.bedNumber} of room ${room.roomNumber}? This cannot be undone.`)) dropBed.mutate(bed) }}><Trash2 size={14} /> Delete</Button> : null}
            </div>
          </li>
        ))}
      </ul>
      {!room.beds.length ? <p className="text-sm text-ink-600">No beds in this room yet.</p> : null}
      {property.canAddRooms && room.status === 'ACTIVE' ? (
        <button type="button" onClick={() => onAddBed(room)} className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-ink-300 p-4 text-sm font-semibold text-ink-800 hover:border-brand hover:text-brand focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand/30"><Plus size={17} /> Add bed</button>
      ) : null}
      {property.canRemoveRooms ? (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
          <p className="text-xs text-ink-600">{room.beds.some(taken) ? 'A room or bed can be deleted once nobody is staying in it or has booked it.' : 'Past records of this room are kept.'}</p>
          {!room.beds.some(taken) ? <Button size="sm" variant="danger" loading={dropRoom.isPending} onClick={() => { if (window.confirm(`Delete room ${room.roomNumber}${room.beds.length ? ` and its ${plural(room.beds.length, 'bed')}` : ''}? This cannot be undone.`)) dropRoom.mutate(room) }}><Trash2 size={14} /> Delete room</Button> : null}
        </div>
      ) : null}
      {shifting ? <ShiftRoomModal open tenant={shifting.tenant} propertyId={property._id} currentBedId={shifting.bedId} onClose={() => { setShifting(null); onClose() }} /> : null}
    </Modal>
  )
}

// Every room as a square, floor by floor, with one coloured mark per bed.
export function RoomMap({ propertyId }) {
  const query = useQuery({ queryKey: ['room-map', propertyId], queryFn: () => roomApi.map(propertyId ? { propertyId } : {}), refetchOnMount: 'always' })
  const [only, setOnly] = useState(null)
  const [floorOnly, setFloorOnly] = useState(null)
  const [search, setSearch] = useState('')
  const [tip, setTip] = useState(null)
  const [selection, setSelection] = useState(null)
  // The forms: { type: 'FLOOR' } | { type: 'ROOM', property, floor } | { type: 'BED' | 'EDIT', room } | { type: 'RESIDENT', property, room, bed }
  const [adding, setAdding] = useState(null)
  const refresh = useRefreshRooms()
  const dropFloor = useMutation({
    mutationFn: ({ propertyId, floor }) => roomApi.removeFloor(propertyId, floor),
    onSuccess: () => { toast.success('Floor removed.'); refresh() },
    onError: (e) => toast.error(e.message),
  })

  // The tooltip is pinned to the screen, so it goes away as soon as the page moves.
  useEffect(() => {
    const hide = () => setTip(null)
    window.addEventListener('scroll', hide, true)
    return () => window.removeEventListener('scroll', hide, true)
  }, [])

  if (query.isLoading) return <TableSkeleton rows={5} />
  if (query.isError) return <ErrorState message={query.error.message} onRetry={query.refetch} />
  const { counts = {}, properties = [] } = query.data || {}
  const q = search.trim().toLowerCase()
  const matches = (room) => !q || String(room.roomNumber).toLowerCase().includes(q) || room.beds.some((b) => `${b.resident?.name || ''} ${b.booking?.name || ''}`.toLowerCase().includes(q))
  const total = Object.values(counts).reduce((a, b) => a + b, 0)
  const addable = properties.filter((p) => p.canAddRooms)
  const filtering = Boolean(only || q || floorOnly !== null)
  const allFloors = [...new Set(properties.flatMap((p) => asArray(p.floors).map((f) => f.floor)))].sort((a, b) => a - b)
  // A floor with no rooms yet is shown unless a filter or search is on.
  const visible = (floor, list) => (filtering ? list.length > 0 : true)

  return (
    <div className="grid gap-5">
      {addable.length ? <div className="flex justify-end"><Button onClick={() => setAdding({ type: 'FLOOR' })}><Plus size={16} /> Add floor</Button></div> : null}
      <Card className="grid gap-3.5 p-4">
        <div className="-mx-1 flex items-center gap-2 overflow-x-auto px-1 pb-1 sm:flex-wrap sm:overflow-visible [scrollbar-width:none] [&::-webkit-scrollbar]:hidden [&>button]:shrink-0" role="group" aria-label="Show beds by status">
          <button
            type="button"
            aria-pressed={!only}
            onClick={() => setOnly(null)}
            className={cx(
              'rounded-full border px-3.5 py-1.5 text-xs font-semibold transition sm:text-sm',
              !only ? 'border-brand bg-brand text-white shadow-sm' : 'border-line bg-paper/50 text-ink-600 hover:border-ink-300 hover:text-ink-950'
            )}
          >
            All {plural(total, 'bed')}
          </button>
          {Object.entries(BED_STATES).map(([state, meta]) => (
            <button
              key={state}
              type="button"
              aria-pressed={only === state}
              onClick={() => setOnly(only === state ? null : state)}
              className={cx(
                'flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs font-medium transition sm:text-sm',
                only === state ? 'border-brand bg-brand-soft font-semibold text-brand shadow-sm' : 'border-line bg-paper/50 text-ink-700 hover:border-ink-300 hover:text-ink-950'
              )}
            >
              <span className={cx('h-3 w-2.5 rounded-[3px]', meta.pill)} />
              <span>{meta.label}</span>
              <span className="tabular rounded-full bg-ink-100 px-1.5 py-0.5 text-[11px] font-bold text-ink-700">{counts[state] || 0}</span>
            </button>
          ))}
        </div>
        {allFloors.length > 1 ? (
          <div className="-mx-1 flex items-center gap-2 overflow-x-auto px-1 pb-1 sm:flex-wrap sm:overflow-visible [scrollbar-width:none] [&::-webkit-scrollbar]:hidden [&>button]:shrink-0" role="group" aria-label="Show one floor">
            <button
              type="button"
              aria-pressed={floorOnly === null}
              onClick={() => setFloorOnly(null)}
              className={cx(
                'rounded-full border px-3 py-1 text-xs font-semibold transition',
                floorOnly === null ? 'border-ink-950 bg-ink-950 text-paper' : 'border-line text-ink-600 hover:border-ink-300'
              )}
            >
              All floors
            </button>
            {allFloors.map((f) => (
              <button
                key={f}
                type="button"
                aria-pressed={floorOnly === f}
                onClick={() => setFloorOnly(floorOnly === f ? null : f)}
                className={cx(
                  'rounded-full border px-3 py-1 text-xs font-semibold transition',
                  floorOnly === f ? 'border-ink-950 bg-ink-950 text-paper' : 'border-line text-ink-600 hover:border-ink-300'
                )}
              >
                {floorName(f)}
              </button>
            ))}
          </div>
        ) : null}
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative min-w-[220px] max-w-sm flex-1">
            <Search size={15} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-400" aria-hidden="true" />
            <Input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Find room number or resident…"
              aria-label="Find a room or resident"
              className="pl-9"
            />
          </div>
          {filtering ? (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => { setOnly(null); setFloorOnly(null); setSearch('') }}
            >
              <X size={14} /> Clear filters
            </Button>
          ) : null}
        </div>
      </Card>

      {properties.map((property) => {
        const floors = asArray(property.floors)
          .filter((f) => floorOnly === null || f.floor === floorOnly)
          .map((f) => ({ ...f, shown: f.rooms.filter((r) => matches(r) && (!only || r.beds.some((b) => b.state === only))) }))
          .filter((f) => visible(f.floor, f.shown))
        if (!floors.length && (filtering || !property.canAddRooms)) return null
        return (
          <section key={property._id} className="grid gap-4">
            {properties.length > 1 ? <h2 className="font-display text-2xl text-ink-950">{property.name}</h2> : null}
            {!floors.length ? <Card className="p-5 text-sm text-ink-600">No floors yet. Use “Add floor” to begin.</Card> : null}
            {floors.map(({ floor, rooms, shown }) => {
              const n = countStates(rooms.flatMap((r) => r.beds))
              const beds = Object.values(n).reduce((a, b) => a + b, 0)
              return (
                <Card key={floor} className="p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold uppercase tracking-[0.16em] text-ink-600">{floorName(floor)}</h3>
                    <div className="flex flex-wrap items-center gap-3">
                      <p className="text-sm text-ink-600">{plural(rooms.length, 'room')} · {plural(beds, 'bed')} · <strong className="text-brand">{n.VACANT || 0} vacant</strong>{n.MAINTENANCE ? ` · ${n.MAINTENANCE} maintenance` : ''}</p>
                      {property.canAddRooms ? <Button size="sm" variant="secondary" onClick={() => setAdding({ type: 'ROOM', property, floor })}><Plus size={14} /> Add room</Button> : null}
                    </div>
                  </div>
                  {/* The share of each status on this floor. */}
                  <div className="mt-2 flex h-1.5 overflow-hidden rounded-full bg-ink-100" aria-hidden="true">
                    {Object.keys(BED_STATES).map((state) => (n[state] ? <span key={state} className={BED_STATES[state].bar} style={{ width: `${(n[state] / beds) * 100}%` }} /> : null))}
                  </div>
                  <div className="mt-3 grid grid-cols-[repeat(auto-fill,minmax(104px,1fr))] gap-3">
                    {shown.map((room) => <RoomTile key={room._id} room={room} onTip={setTip} onOpen={(r) => setSelection({ room: r, property })} />)}
                  </div>
                  {!rooms.length ? (
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-3 text-sm text-ink-600">
                      <p>No rooms on this floor yet.</p>
                      {property.canAddRooms ? <button type="button" className="text-danger hover:underline" onClick={() => { if (window.confirm(`Remove ${floorName(floor)}?`)) dropFloor.mutate({ propertyId: property._id, floor }) }}>Remove floor</button> : null}
                    </div>
                  ) : null}
                </Card>
              )
            })}
          </section>
        )
      })}
      {(filtering ? !properties.some((p) => p.floors.some((f) => f.rooms.some((r) => matches(r) && (!only || r.beds.some((b) => b.state === only))))) : !addable.length && !total) ? <EmptyState title="No rooms to show" description={filtering ? 'Change the filter or search.' : 'Rooms and beds will appear here.'} /> : null}
      <Tooltip tip={tip} />
      <RoomModal
        selection={selection}
        onClose={() => setSelection(null)}
        onEdit={(room) => { setSelection(null); setAdding({ type: 'EDIT', room }) }}
        onBedDeleted={(id) => setSelection((s) => s && { ...s, room: { ...s.room, beds: s.room.beds.filter((b) => b._id !== id) } })}
        onAddBed={(room) => { setSelection(null); setAdding({ type: 'BED', room }) }}
        onAddResident={(bed) => {
          const current = selection
          setSelection(null)
          if (current) setAdding({ type: 'RESIDENT', property: current.property, room: current.room, bed })
        }}
      />
      {adding?.type === 'FLOOR' ? <AddFloorModal properties={addable} onClose={() => setAdding(null)} /> : null}
      {adding?.type === 'ROOM' ? <AddRoomModal property={adding.property} floor={adding.floor} onClose={() => setAdding(null)} /> : null}
      {adding?.type === 'BED' ? <AddBedModal room={adding.room} onClose={() => setAdding(null)} /> : null}
      {adding?.type === 'EDIT' ? <EditRoomModal room={adding.room} onClose={() => setAdding(null)} /> : null}
      {adding?.type === 'RESIDENT' ? (
        <AddResidentModal
          open
          property={adding.property}
          room={adding.room}
          bed={adding.bed}
          onClose={() => setAdding(null)}
        />
      ) : null}
    </div>
  )
}
