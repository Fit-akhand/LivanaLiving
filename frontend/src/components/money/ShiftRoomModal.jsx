// Move a resident to another bed or room in the same property. Only free beds are offered.
import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { allocationApi, roomApi } from '../../services/apis'
import { Button, Field, Select, TableSkeleton } from '../ui'
import { Modal } from '../modals/Modal'
import { toast } from '../../store/toastStore'
import { asArray } from '../../utils/collections'

const floorWord = (floor) => (floor === 0 ? 'Ground floor' : `Floor ${floor}`)

export function ShiftRoomModal({ open, onClose, tenant, propertyId, currentBedId }) {
  const qc = useQueryClient()
  const [roomId, setRoomId] = useState('')
  const [bedId, setBedId] = useState('')
  const map = useQuery({ queryKey: ['room-map', propertyId], queryFn: () => roomApi.map({ propertyId }), enabled: open && Boolean(propertyId) })
  const property = asArray(map.data?.properties).find((p) => p._id === propertyId) || asArray(map.data?.properties)[0]
  const rooms = asArray(property?.floors)
    .flatMap((f) => f.rooms)
    .map((r) => ({ ...r, free: r.beds.filter((b) => b.state === 'VACANT' && !b.booked && b._id !== currentBedId) }))
    .filter((r) => r.status === 'ACTIVE' && r.free.length)
  const room = rooms.find((r) => r._id === roomId)

  const move = useMutation({
    mutationFn: () => allocationApi.shift({ tenantId: tenant._id, toBedId: bedId }),
    onSuccess: (result) => {
      toast.success(`${tenant.name} moved to room ${result.room.roomNumber}, bed ${result.bed.bedNumber}.`)
      ;['room-map', 'allocations', 'tenant', 'tenants', 'rent-plans', 'dashboard', 'collectable'].forEach((key) => qc.invalidateQueries({ queryKey: [key] }))
      onClose()
    },
    onError: (e) => toast.error(e.errors?.[0]?.message || e.message),
  })

  return (
    <Modal open={open} title={`Shift ${tenant?.name || 'resident'}`} onClose={onClose} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button disabled={!bedId} loading={move.isPending} onClick={() => move.mutate()}>Move here</Button></>}>
      {map.isLoading ? <TableSkeleton rows={2} /> : null}
      {map.isError ? <p className="text-sm text-danger">{map.error.message}</p> : null}
      {map.data && !rooms.length ? <p className="text-sm text-ink-600">There is no free bed in this property right now.</p> : null}
      {rooms.length ? (
        <div className="grid gap-4">
          <Field label="Room" required>
            <Select value={roomId} onChange={(e) => { setRoomId(e.target.value); setBedId('') }}>
              <option value="">Choose a room with a free bed</option>
              {rooms.map((r) => <option key={r._id} value={r._id}>Room {r.roomNumber} · {floorWord(r.floor)} · {r.free.length} free</option>)}
            </Select>
          </Field>
          <Field label="Bed" required>
            <Select value={bedId} onChange={(e) => setBedId(e.target.value)} disabled={!room}>
              <option value="">{room ? 'Choose a bed' : 'Choose a room first'}</option>
              {room?.free.map((b) => <option key={b._id} value={b._id}>Bed {b.bedNumber}</option>)}
            </Select>
          </Field>
          <p className="text-sm text-ink-600">The stay in the old bed ends today and a new one starts today. Rent, bills and payments stay as they are. The agreement is not changed; make a new one if the room should be written in it.</p>
        </div>
      ) : null}
    </Modal>
  )
}
