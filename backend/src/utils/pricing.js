import { MAX_FACILITIES, MAX_FACILITY_LENGTH } from '../constants/facilities.js'

// Prices are per bed per month. A property has a price, deposit and facilities; a room may have its own
// for any of the three. Nothing given means "not given": it is never guessed or filled with zero.

const amount = (value) => (Number.isFinite(value) && value >= 0 ? value : null)
// A price of zero is treated as not given; a deposit of zero is a real answer ("no deposit").
const price = (value) => (amount(value) > 0 ? value : null)

export const cleanFacilities = (list) => {
  const seen = new Set()
  const out = []
  for (const raw of list || []) {
    const name = String(raw ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_FACILITY_LENGTH)
    const key = name.toLowerCase()
    if (!name || seen.has(key)) continue
    seen.add(key)
    out.push(name)
    if (out.length === MAX_FACILITIES) break
  }
  return out
}

// What applies to one room (or to the property itself when no room is given).
export const effectiveOffer = (property, room = null) => {
  const base = property?.offer || {}
  const own = room?.offer || {}
  const roomPrice = price(own.monthlyPrice)
  const roomDeposit = amount(own.deposit)
  const roomFacilities = own.facilities?.length ? [...own.facilities] : null
  const monthlyPrice = roomPrice ?? price(base.monthlyPrice)
  const deposit = roomDeposit ?? amount(base.deposit)
  const facilities = roomFacilities ?? [...(base.facilities || [])]
  return {
    monthlyPrice,
    deposit,
    facilities,
    priceSource: roomPrice !== null ? 'ROOM' : monthlyPrice !== null ? 'PROPERTY' : null,
    depositSource: roomDeposit !== null ? 'ROOM' : deposit !== null ? 'PROPERTY' : null,
    facilitiesSource: roomFacilities ? 'ROOM' : facilities.length ? 'PROPERTY' : null,
  }
}

// The lowest and highest of the values that were given. `missing` says some have none.
export const rangeOf = (values) => {
  const given = values.filter((v) => v !== null && v !== undefined)
  return {
    min: given.length ? Math.min(...given) : null,
    max: given.length ? Math.max(...given) : null,
    missing: given.length < values.length,
  }
}

// The summary for a public page: prices by sharing type, deposit range and facilities.
export const publicOffer = (property, rooms) => {
  const offers = rooms.map((room) => ({ type: room.type, ...effectiveOffer(property, room) }))
  const all = offers.length ? offers : [effectiveOffer(property)]
  const types = [...new Set(offers.map((o) => o.type))]
  const everywhere = cleanFacilities(property?.offer?.facilities)
  const common = new Set(everywhere.map((f) => f.toLowerCase()))
  return {
    price: rangeOf(all.map((o) => o.monthlyPrice)),
    deposit: rangeOf(all.map((o) => o.deposit)),
    byType: Object.fromEntries(types.map((type) => [type, rangeOf(offers.filter((o) => o.type === type).map((o) => o.monthlyPrice))])),
    facilities: everywhere,
    // Listed only for particular rooms.
    someRooms: cleanFacilities(offers.flatMap((o) => o.facilities)).filter((f) => !common.has(f.toLowerCase())),
  }
}

// What changed between two offers, for the record. Returns null when nothing did.
export const offerChange = (before = {}, after = {}) => {
  const shape = (o) => ({ monthlyPrice: o?.monthlyPrice ?? null, deposit: o?.deposit ?? null, facilities: [...(o?.facilities || [])] })
  const from = shape(before)
  const to = shape(after)
  return JSON.stringify(from) === JSON.stringify(to) ? null : { before: from, after: to }
}

// Records where a booking's agreed rent or deposit differs from what it was, or from the listed price.
export const bookingPriceChanges = ({ previous = null, agreed, listed, by, stage, at = new Date() }) =>
  [['monthlyRent', 'listPrice'], ['depositAmount', 'listDeposit']].flatMap(([field, listField]) => {
    const to = agreed[field]
    if (to === undefined || to === null) return []
    const list = listed[listField] ?? null
    // At booking the price starts from the listed one; later it starts from what was agreed before.
    const from = previous ? previous[field] ?? null : list
    if (from === null || Number(from) === Number(to)) return []
    return [{ field, from, to, listed: list, stage, by: by?._id || null, byName: by?.name || null, at }]
  })
