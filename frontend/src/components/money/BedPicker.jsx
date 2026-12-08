import { useEffect } from 'react'
import { useQuery } from '@tanstack/react-query'
import { bookingApi } from '../../services/apis'
import { Button, Field, Select } from '../ui'
import { asArray } from '../../utils/collections'
import { formatDate } from '../../utils/format'

const TYPE = { SINGLE: 'Single', DOUBLE: 'Twin', TRIPLE: 'Triple', DORMITORY: 'Dormitory' }
const stateText = (bed) =>
  ({
    FREE: 'free',
    FREES_ON: `vacant from ${formatDate(bed.leavesOn)}`,
    LATER: `vacant from ${formatDate(bed.leavesOn)}`,
    MAINTENANCE: 'under maintenance',
    HELD: 'booked',
    OCCUPIED: 'occupied',
    UNAVAILABLE: 'not in use',
  })[bed.state]

// What a booking offers: beds that are free, will be vacant, or are under maintenance. Occupied, booked and
// switched-off beds are left out.
export const BOOKING_BEDS = ['FREE', 'FREES_ON', 'LATER', 'MAINTENANCE']
export const ALL_BEDS = ['FREE', 'FREES_ON', 'LATER', 'MAINTENANCE', 'HELD', 'OCCUPIED', 'UNAVAILABLE']

const summary = (beds) => {
  const count = (state) => beds.filter((b) => b.state === state).length
  const free = count('FREE') + count('FREES_ON')
  const later = count('LATER')
  const repair = count('MAINTENANCE')
  return [free ? `${free} free` : '', later ? `${later} vacant later` : '', repair ? `${repair} maintenance` : ''].filter(Boolean).join(', ') || 'none free'
}

// Rooms and beds of a property. `show` lists the bed states that appear, `allow` those that can be chosen.
// With `onPickDate`, beds that become vacant later are offered with their date.
export function BedPicker({ propertyId, moveInDate, bookingId, roomId, bedId, onChange, show = BOOKING_BEDS, allow = ['FREE', 'FREES_ON'], bedRequired, emptyLabel = 'Decide later', onPickDate, onListed }) {
  const params = { propertyId, ...(moveInDate ? { moveInDate } : {}), ...(bookingId ? { bookingId } : {}) }
  const query = useQuery({ queryKey: ['bed-options', params], queryFn: () => bookingApi.beds(params), enabled: Boolean(propertyId) })
  // The bed already chosen stays visible whatever its state.
  const rooms = asArray(query.data)
    .map((r) => ({ ...r, beds: r.beds.filter((b) => show.includes(b.state) || b._id === bedId) }))
    .filter((r) => r.beds.length || r._id === roomId)
  const room = rooms.find((r) => r._id === roomId)
  // Tells the form the listed price and deposit of the chosen room (undefined while no room is chosen).
  const listed = room?.offer
  const listedKey = listed ? `${listed.monthlyPrice}|${listed.deposit}` : ''
  useEffect(() => { onListed?.(listed ? { monthlyPrice: listed.monthlyPrice, deposit: listed.deposit } : null) }, [roomId, listedKey]) // eslint-disable-line react-hooks/exhaustive-deps
  const later = rooms.flatMap((r) => r.beds.filter((b) => b.state === 'LATER').map((b) => ({ ...b, room: r }))).sort((a, b) => a.leavesOn.localeCompare(b.leavesOn))

  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Field label="Room" required={bedRequired}>
        <Select value={roomId || ''} onChange={(e) => onChange({ roomId: e.target.value, bedId: '' })} required={bedRequired}>
          <option value="">{query.isLoading ? 'Loading…' : bedRequired ? 'Choose a room' : emptyLabel}</option>
          {rooms.map((r) => <option key={r._id} value={r._id}>Room {r.roomNumber} · {TYPE[r.type] || r.type} · {summary(r.beds)}</option>)}
        </Select>
      </Field>
      <Field label="Bed" required={bedRequired}>
        <Select value={bedId || ''} onChange={(e) => onChange({ roomId, bedId: e.target.value })} required={bedRequired} disabled={!room}>
          <option value="">{room ? (bedRequired ? 'Choose a bed' : 'Any bed') : 'Choose a room first'}</option>
          {room?.beds.map((b) => <option key={b._id} value={b._id} disabled={!allow.includes(b.state)}>Bed {b.bedNumber} · {stateText(b)}</option>)}
        </Select>
      </Field>
      {query.isError ? <p className="text-sm text-danger sm:col-span-2">{query.error.message}</p> : null}
      {query.data && !rooms.length ? <p className="text-sm text-warning sm:col-span-2">No bed is free or becoming vacant in this property.</p> : null}
      {onPickDate && later.length ? (
        <div className="rounded-xl border border-line p-3 sm:col-span-2">
          <p className="text-sm font-semibold text-ink-950">Becoming vacant later</p>
          <ul className="mt-1 divide-y divide-line">
            {later.map((b) => (
              <li key={b._id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                <span>Room {b.room.roomNumber} · Bed {b.bedNumber} · vacant from <strong>{formatDate(b.leavesOn)}</strong></span>
                <Button type="button" size="sm" variant="secondary" onClick={() => onPickDate(b.leavesOn, b.room._id, b._id)}>Book from this date</Button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  )
}
