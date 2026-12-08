import Booking, { OPEN_BOOKING_STATUSES } from '../models/Booking.js'

// Which beds are held by an open booking. Kept separate so allocation and vacancy code can use it.
export const openBookingForBed = (bedId, excludeBookingId = null) =>
  Booking.findOne({
    bed: bedId,
    status: { $in: OPEN_BOOKING_STATUSES },
    ...(excludeBookingId ? { _id: { $ne: excludeBookingId } } : {}),
  })

export const heldBedIds = async (propertyId, excludeBookingId = null) => {
  const ids = await Booking.find({
    property: propertyId,
    status: { $in: OPEN_BOOKING_STATUSES },
    bed: { $ne: null },
    ...(excludeBookingId ? { _id: { $ne: excludeBookingId } } : {}),
  }).distinct('bed')
  return new Set(ids.map(String))
}
