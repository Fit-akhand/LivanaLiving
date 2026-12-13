import Allocation from '../models/Allocation.js'
import { recordChange } from './changeLogService.js'
import PriceChange from '../models/PriceChange.js'
import Property from '../models/Property.js'
import RentPlan from '../models/RentPlan.js'
import Room from '../models/Room.js'
import '../models/Bed.js'
import '../models/Tenant.js'
import { FACILITY_PRESETS } from '../constants/facilities.js'
import { PERMISSIONS } from '../constants/permissions.js'
import { cleanFacilities, effectiveOffer, offerChange } from '../utils/pricing.js'
import { checkPropertyAccess, createError, isOwner } from './access.js'

// Anyone who works with the property's rooms, beds or bookings may see its prices.
const VIEW = [PERMISSIONS.VIEW_ROOMS, PERMISSIONS.VIEW_BEDS, PERMISSIONS.VIEW_BOOKINGS, PERMISSIONS.MANAGE_BOOKINGS]

const ownerOnly = (user) => {
  if (!isOwner(user)) throw createError('Only the owner can change prices.', 403)
}

const findProperty = async (user, propertyId) => {
  const property = await Property.findOne({ _id: propertyId, organization: user.organization })
  if (!property) throw createError('Property not found.', 404)
  return property
}

const roomsOf = (propertyId) =>
  Room.find({ property: propertyId, deletedAt: null, status: { $in: ['ACTIVE', 'MAINTENANCE'] } })
    .select('roomNumber floor type capacity status offer')
    .sort({ floor: 1, roomNumber: 1 })
    .collation({ locale: 'en', numericOrdering: true })
    .lean()

const stored = (offer) => ({
  monthlyPrice: offer?.monthlyPrice ?? null,
  deposit: offer?.deposit ?? null,
  facilities: [...(offer?.facilities || [])],
})

export const getPricing = async ({ user, propertyId }) => {
  await checkPropertyAccess({ user, propertyId, permission: VIEW })
  const property = await findProperty(user, propertyId)
  const [rooms, history] = await Promise.all([
    roomsOf(propertyId),
    isOwner(user) ? PriceChange.find({ organization: user.organization, property: propertyId }).sort({ createdAt: -1 }).limit(50).lean() : [],
  ])
  return {
    property: { _id: property._id, name: property.name },
    offer: stored(property.offer),
    rooms: rooms.map((room) => ({
      _id: room._id,
      roomNumber: room.roomNumber,
      floor: room.floor,
      type: room.type,
      capacity: room.capacity,
      offer: stored(room.offer),
      effective: effectiveOffer(property, room),
    })),
    presets: FACILITY_PRESETS,
    history,
    canEdit: isOwner(user),
  }
}

// "rent ₹8000 to ₹9000, security ₹8000 to ₹9000" for the change log; facilities are only named.
const priceText = (before, after) => {
  const money = (v) => (v === null || v === undefined ? 'none' : `₹${v}`)
  const parts = []
  if ((before?.monthlyPrice ?? null) !== (after.monthlyPrice ?? null)) parts.push(`rent ${money(before?.monthlyPrice)} to ${money(after.monthlyPrice)}`)
  if ((before?.deposit ?? null) !== (after.deposit ?? null)) parts.push(`security ${money(before?.deposit)} to ${money(after.deposit)}`)
  if (JSON.stringify(before?.facilities || []) !== JSON.stringify(after.facilities || [])) parts.push('facilities')
  return parts.length ? `: ${parts.join(', ')}` : ''
}

const nextOffer = (data) => ({
  monthlyPrice: data.monthlyPrice || null,
  deposit: data.deposit ?? null,
  facilities: cleanFacilities(data.facilities),
})

const record = (user, entry) =>
  PriceChange.create({ organization: user.organization, changedBy: user._id, changedByName: user.name, ...entry })

// Saving a price changes what new bookings are offered. It never touches the rent of anyone already staying;
// residentsOnOtherRent and applyRentChange do that, only when the owner says so for each person.
export const savePropertyOffer = async ({ user, propertyId, data }) => {
  ownerOnly(user)
  const property = await findProperty(user, propertyId)
  const after = nextOffer(data)
  const change = offerChange(stored(property.offer), after)
  if (change) {
    await Property.updateOne({ _id: property._id }, { $set: { offer: after } })
    await record(user, { property: property._id, kind: 'PROPERTY', ...change })
    await recordChange({ user, area: 'PRICE', property: property._id, action: `Price for ${property.name} changed${priceText(stored(property.offer), after)}.` })
  }
  return getPricing({ user, propertyId })
}

export const saveRoomOffer = async ({ user, roomId, data }) => {
  ownerOnly(user)
  const room = await Room.findOne({ _id: roomId, organization: user.organization, deletedAt: null })
  if (!room) throw createError('Room not found.', 404)
  const after = nextOffer(data)
  const change = offerChange(stored(room.offer), after)
  if (change) {
    await Room.updateOne({ _id: room._id }, { $set: { offer: after } })
    await record(user, { property: room.property, room: room._id, roomNumber: room.roomNumber, kind: 'ROOM', ...change })
    await recordChange({ user, area: 'PRICE', property: room.property, room: room.roomNumber, action: `Price for room ${room.roomNumber} changed${priceText(stored(room.offer), after)}.` })
  }
  return getPricing({ user, propertyId: room.property })
}

// Residents whose monthly rent is not the listed price of their bed. Beds with no listed price are left out.
export const residentsOnOtherRent = async ({ user, propertyId }) => {
  ownerOnly(user)
  const property = await findProperty(user, propertyId)
  const plans = await RentPlan.find({ organization: user.organization, property: propertyId, status: 'ACTIVE' }).select('tenant allocation monthlyRent').lean()
  const allocations = await Allocation.find({ _id: { $in: plans.map((p) => p.allocation) }, status: 'ACTIVE' })
    .populate('room', 'roomNumber offer')
    .populate('bed', 'bedNumber')
    .populate('tenant', 'name status')
    .lean()
  const byId = new Map(allocations.map((a) => [String(a._id), a]))

  return plans
    .flatMap((plan) => {
      const allocation = byId.get(String(plan.allocation))
      if (!allocation?.tenant || !allocation.room || allocation.tenant.status === 'LEFT') return []
      const listed = effectiveOffer(property, allocation.room).monthlyPrice
      if (listed === null || listed === plan.monthlyRent) return []
      return [{
        planId: plan._id,
        tenantId: allocation.tenant._id,
        name: allocation.tenant.name,
        roomNumber: allocation.room.roomNumber,
        bedNumber: allocation.bed?.bedNumber || null,
        currentRent: plan.monthlyRent,
        listedPrice: listed,
      }]
    })
    .sort((a, b) => a.roomNumber.localeCompare(b.roomNumber, 'en', { numeric: true }) || a.name.localeCompare(b.name))
}

// The owner confirms each resident with the old and new amount they saw. If either has moved since, nothing
// at all is changed and they are asked to look again. Rent bills already made keep their amount.
export const applyRentChange = async ({ user, propertyId, changes }) => {
  const now = await residentsOnOtherRent({ user, propertyId })
  const byPlan = new Map(now.map((r) => [String(r.planId), r]))
  const chosen = changes.map((change) => {
    const row = byPlan.get(String(change.planId))
    if (!row || row.currentRent !== change.currentRent || row.listedPrice !== change.newRent) {
      throw createError('Prices or rents have changed since this list was shown. Check the list and confirm again.', 409)
    }
    return row
  })

  for (const row of chosen) {
    const updated = await RentPlan.updateOne(
      { _id: row.planId, organization: user.organization, status: 'ACTIVE', monthlyRent: row.currentRent },
      { $set: { monthlyRent: row.listedPrice } }
    )
    if (!updated.modifiedCount) continue
    await record(user, {
      property: propertyId, kind: 'RESIDENT_RENT', tenant: row.tenantId, tenantName: row.name, roomNumber: row.roomNumber,
      before: { monthlyRent: row.currentRent }, after: { monthlyRent: row.listedPrice },
    })
    await recordChange({ user, area: 'RENT', property: propertyId, room: row.roomNumber, subject: row.name, action: `${row.name}'s rent moved to the listed price: ₹${row.currentRent} to ₹${row.listedPrice} a month.` })
  }
  return { changed: chosen.length, residents: await residentsOnOtherRent({ user, propertyId }) }
}
