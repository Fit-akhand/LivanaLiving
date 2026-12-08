import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { bedApi, roomApi } from '../../services/apis'
import { Button, Field, Input, Select } from '../../components/ui'
import { Modal } from '../../components/modals/Modal'
import { toast } from '../../store/toastStore'

const TYPES = { SINGLE: 'Single', DOUBLE: 'Twin', TRIPLE: 'Triple', DORMITORY: 'Dormitory' }
export const floorName = (floor) => (floor === 0 ? 'Ground floor' : `Floor ${floor}`)
const typeFor = (beds) => ['SINGLE', 'DOUBLE', 'TRIPLE'][beds - 1] || 'DORMITORY'
const fail = (e) => toast.error(e.errors?.[0]?.message || e.message)

// A, B, C … then B27 and so on: the first label not used in the room yet.
const nextBedLabel = (taken) => {
  const used = new Set(taken.map((t) => String(t).toUpperCase()))
  for (let i = 0; i < 100; i += 1) {
    const label = i < 26 ? String.fromCharCode(65 + i) : `B${i + 1}`
    if (!used.has(label)) return label
  }
  return ''
}

// 101, 102 … on floor 1 and G01, G02 … on the ground floor, skipping numbers already used.
const nextRoomNumber = (floor, taken) => {
  const used = new Set(taken.map((t) => String(t).toUpperCase()))
  for (let n = 1; n < 100; n += 1) {
    const number = `${floor === 0 ? 'G' : floor}${String(n).padStart(2, '0')}`
    if (!used.has(number)) return number
  }
  return ''
}

// Everything the map, the room list and bed choices show.
export const useRefreshRooms = () => {
  const qc = useQueryClient()
  return () => ['room-map', 'rooms', 'beds', 'bed-options', 'properties'].forEach((key) => qc.invalidateQueries({ queryKey: [key] }))
}

function FormModal({ title, onClose, onSubmit, saving, action, children }) {
  return (
    <Modal open title={title} onClose={onClose} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" form="room-map-form" loading={saving}>{action}</Button></>}>
      <form id="room-map-form" className="grid gap-4" onSubmit={(e) => { e.preventDefault(); onSubmit() }}>{children}</form>
    </Modal>
  )
}

export function AddFloorModal({ properties, onClose }) {
  const refresh = useRefreshRooms()
  const nextFloor = (property) => (property?.floors.length ? Math.max(...property.floors.map((f) => f.floor)) + 1 : 0)
  const [propertyId, setPropertyId] = useState(properties[0]?._id || '')
  const property = properties.find((p) => p._id === propertyId)
  const [floor, setFloor] = useState(null)
  const chosen = floor ?? String(nextFloor(property))
  const exists = property?.floors.some((f) => String(f.floor) === chosen)
  const save = useMutation({
    mutationFn: () => roomApi.addFloor({ propertyId, floor: Number(chosen) }),
    onSuccess: () => { toast.success(`${floorName(Number(chosen))} added. Now add its rooms.`); refresh(); onClose() },
    onError: fail,
  })

  return (
    <FormModal title="Add floor" action="Add floor" saving={save.isPending} onClose={onClose} onSubmit={() => (exists ? toast.error('This floor is already there.') : save.mutate())}>
      {properties.length > 1 ? <Field label="Property" required><Select value={propertyId} onChange={(e) => { setPropertyId(e.target.value); setFloor(null) }}>{properties.map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}</Select></Field> : null}
      <Field label="Floor number" required hint="0 is the ground floor" error={exists ? 'This floor is already there.' : undefined}><Input type="number" min="0" max="100" value={chosen} onChange={(e) => setFloor(e.target.value)} required /></Field>
    </FormModal>
  )
}

export function AddRoomModal({ property, floor, onClose }) {
  const refresh = useRefreshRooms()
  const taken = property.floors.flatMap((f) => f.rooms.map((r) => r.roomNumber))
  const [form, setForm] = useState({ roomNumber: nextRoomNumber(floor, taken), beds: 2, type: '', createBeds: true })
  const beds = Number(form.beds)
  const save = useMutation({
    mutationFn: async () => {
      const room = await roomApi.create({ propertyId: property._id, roomNumber: form.roomNumber.trim(), floor, type: form.type || typeFor(beds), capacity: beds })
      let failed = 0
      if (form.createBeds) {
        const labels = []
        for (let i = 0; i < beds; i += 1) labels.push(nextBedLabel(labels))
        for (const bedNumber of labels) await bedApi.create(room._id, { bedNumber }).catch(() => { failed += 1 })
      }
      return failed
    },
    onSuccess: (failed) => {
      toast.success(`Room ${form.roomNumber} added.`)
      if (failed) toast.error(`${failed} bed(s) could not be added. Open the room to add them.`)
      refresh()
      onClose()
    },
    onError: fail,
  })

  return (
    <FormModal title={`Add room · ${floorName(floor)}`} action="Add room" saving={save.isPending} onClose={onClose} onSubmit={() => save.mutate()}>
      <p className="text-sm text-ink-600">{property.name}</p>
      <Field label="Room number" required><Input value={form.roomNumber} onChange={(e) => setForm({ ...form, roomNumber: e.target.value })} required maxLength={20} /></Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Number of beds" required><Input type="number" min="1" max="100" value={form.beds} onChange={(e) => setForm({ ...form, beds: e.target.value })} required /></Field>
        <Field label="Room type"><Select value={form.type || typeFor(beds || 1)} onChange={(e) => setForm({ ...form, type: e.target.value })}>{Object.entries(TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
      </div>
      <label className="flex items-center gap-2 text-sm text-ink-800"><input type="checkbox" className="h-4 w-4 accent-[var(--color-brand)]" checked={form.createBeds} onChange={(e) => setForm({ ...form, createBeds: e.target.checked })} /> Create the beds now (A, B, C …)</label>
    </FormModal>
  )
}

export function AddBedModal({ room, onClose }) {
  const refresh = useRefreshRooms()
  const [bedNumber, setBedNumber] = useState(() => nextBedLabel(room.beds.map((b) => b.bedNumber)))
  const inUse = room.beds.filter((b) => b.state !== 'INACTIVE').length
  // A full room has to grow before it can take another bed.
  const grows = inUse >= room.capacity
  const save = useMutation({
    mutationFn: async () => {
      if (grows) await roomApi.update(room._id, { capacity: inUse + 1 })
      return bedApi.create(room._id, { bedNumber: bedNumber.trim() })
    },
    onSuccess: () => { toast.success(`Bed ${bedNumber} added to room ${room.roomNumber}.`); refresh(); onClose() },
    onError: fail,
  })

  return (
    <FormModal title={`Add bed · Room ${room.roomNumber}`} action="Add bed" saving={save.isPending} onClose={onClose} onSubmit={() => save.mutate()}>
      <Field label="Bed name" required><Input value={bedNumber} onChange={(e) => setBedNumber(e.target.value)} required maxLength={50} /></Field>
      {grows ? <p className="text-sm text-warning">The room is set for {room.capacity} {room.capacity === 1 ? 'bed' : 'beds'}. Adding this one raises it to {inUse + 1}.</p> : null}
    </FormModal>
  )
}

const ROOM_STATUS = { ACTIVE: 'Active', MAINTENANCE: 'Under maintenance', INACTIVE: 'Not in use' }

export function EditRoomModal({ room, onClose }) {
  const refresh = useRefreshRooms()
  const [form, setForm] = useState({ roomNumber: room.roomNumber, floor: String(room.floor), type: room.type, capacity: String(room.capacity), status: room.status })
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value })
  const save = useMutation({
    mutationFn: () => {
      // Only what changed is sent.
      const next = { roomNumber: form.roomNumber.trim(), floor: Number(form.floor), type: form.type, capacity: Number(form.capacity), status: form.status }
      const changed = Object.fromEntries(Object.entries(next).filter(([key, value]) => value !== room[key]))
      return Object.keys(changed).length ? roomApi.update(room._id, changed) : Promise.resolve(null)
    },
    onSuccess: (saved) => { if (saved) { toast.success(`Room ${form.roomNumber.trim()} saved.`); refresh() } onClose() },
    onError: fail,
  })

  return (
    <FormModal title={`Edit room ${room.roomNumber}`} action="Save changes" saving={save.isPending} onClose={onClose} onSubmit={() => save.mutate()}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Room number" required><Input value={form.roomNumber} onChange={set('roomNumber')} required maxLength={20} /></Field>
        <Field label="Floor number" required hint="0 is the ground floor"><Input type="number" min="0" max="100" value={form.floor} onChange={set('floor')} required /></Field>
        <Field label="Room type"><Select value={form.type} onChange={set('type')}>{Object.entries(TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
        <Field label="Capacity (beds)" required><Input type="number" min="1" max="100" value={form.capacity} onChange={set('capacity')} required /></Field>
      </div>
      <Field label="Status"><Select value={form.status} onChange={set('status')}>{Object.entries(ROOM_STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
    </FormModal>
  )
}
