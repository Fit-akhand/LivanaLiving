// The colour a bed gets on the room map.
//   OCCUPIED, VACATING (resident on notice), BOOKED (free but held), VACANT, MAINTENANCE, INACTIVE
export const bedMapState = ({ roomStatus, bedStatus, resident = null, held = false }) => {
  // Someone living there counts first, whatever the room is marked as.
  if (resident) return resident.status === 'NOTICE_PERIOD' ? 'VACATING' : 'OCCUPIED'
  if (roomStatus === 'MAINTENANCE' || bedStatus === 'MAINTENANCE') return 'MAINTENANCE'
  if (roomStatus === 'INACTIVE' || bedStatus === 'INACTIVE') return 'INACTIVE'
  if (bedStatus === 'OCCUPIED') return 'OCCUPIED'
  return held ? 'BOOKED' : 'VACANT'
}
