// Pure rules for bookings and move-in money, kept apart from the database so they can be tested.

const sum = (receipts = []) => receipts.reduce((total, r) => total + (r.amount || 0), 0)

export const tokenPaid = (booking) => sum(booking?.receipts)

export const paymentStatusFor = (asked, paid) => {
  if (paid <= 0) return 'UNPAID'
  return asked > 0 && paid < asked ? 'PARTIAL' : 'PAID'
}

// Whether a bed can be booked for a move-in on `moveInDay` (YYYY-MM-DD).
//   FREE      nobody is in it
//   FREES_ON  the resident is on notice and leaves on or before the move-in day
//   HELD      another open booking has it
//   LATER     the resident leaves after the move-in day, so a later date would work
//   OCCUPIED  someone lives there and has not given notice
//   MAINTENANCE  the bed or its room is under maintenance
//   UNAVAILABLE  switched off, or its room is not in use
export const bedState = ({ bedStatus, roomStatus = 'ACTIVE', held = false, leavesOn = null, moveInDay }) => {
  if (roomStatus === 'MAINTENANCE' || bedStatus === 'MAINTENANCE') return 'MAINTENANCE'
  if (roomStatus !== 'ACTIVE' || !['AVAILABLE', 'OCCUPIED'].includes(bedStatus)) return 'UNAVAILABLE'
  if (held) return 'HELD'
  if (bedStatus === 'AVAILABLE') return 'FREE'
  if (!leavesOn) return 'OCCUPIED'
  return leavesOn <= moveInDay ? 'FREES_ON' : 'LATER'
}

export const canBook = (state) => state === 'FREE' || state === 'FREES_ON'

const fail = (message) => Object.assign(new Error(message), { statusCode: 400 })
const rupees = (n) => `₹${n.toLocaleString('en-IN')}`

// Splits the money held at move-in between the security deposit and the first month's rent. The booking
// token comes off the first month's rent (anything above it goes to the deposit) unless it is put on the
// deposit. Money collected on the spot is added to each.
export const splitMoveInMoney = ({ token = 0, tokenAppliesTo = 'RENT', depositNow = 0, rentNow = 0, firstMonthRent = 0, agreedDeposit = 0, monthlyRent = 0, maxAdvanceMonths = 12 }) => {
  const toRent = tokenAppliesTo === 'RENT' ? Math.min(token, firstMonthRent) : 0
  const toDeposit = token - toRent
  const deposit = toDeposit + depositNow
  const rent = toRent + rentNow

  if (agreedDeposit > 0 && deposit > agreedDeposit) {
    throw fail(`The deposit received (${rupees(deposit)}) is more than the agreed deposit (${rupees(agreedDeposit)}).`)
  }
  // Rent above the first month is kept as advance rent (up to a year of rent).
  const advance = Math.max(0, rent - firstMonthRent)
  if (advance > 0 && !monthlyRent) {
    throw fail(`The rent received (${rupees(rent)}) is more than the first month's rent (${rupees(firstMonthRent)}).`)
  }
  if (advance > monthlyRent * maxAdvanceMonths) {
    throw fail(`Advance rent can be at most ${maxAdvanceMonths} months of rent (${rupees(monthlyRent * maxAdvanceMonths)}).`)
  }

  return {
    deposit,
    depositFromToken: toDeposit,
    depositPending: Math.max(0, agreedDeposit - deposit),
    rentFromToken: toRent,
    rentNow: rentNow - advance,
    advance,
    rentPending: Math.max(0, firstMonthRent - rent),
  }
}

// Divides the token receipts: the first `rentPart` rupees count as rent, the rest as deposit. Each piece
// keeps the date, method and reference of the receipt it came from.
export const splitReceipts = (receipts = [], rentPart = 0) => {
  let left = rentPart
  const rent = []
  const deposit = []
  for (const receipt of receipts) {
    const r = receipt.toObject ? receipt.toObject() : receipt
    const toRent = Math.min(left, r.amount)
    left -= toRent
    if (toRent > 0) rent.push({ ...r, amount: toRent })
    if (r.amount > toRent) deposit.push({ ...r, amount: r.amount - toRent })
  }
  return { rent, deposit }
}

// What moving someone in uses, with the names shown in the staff permission list.
export const MOVE_IN_PERMISSIONS = {
  MANAGE_BOOKINGS: 'Manage bookings',
  ADD_TENANTS: 'Add tenants',
  ADD_ALLOCATIONS: 'Create allocations',
  ADD_DUES: 'Create rent dues',
}

export const bookingAccess = ({ role, permissions = [] }) => {
  if (role === 'BUSINESS_OWNER') return { manage: true, collect: true, verify: true, moveIn: true, missing: [] }
  const has = new Set(permissions)
  const missing = Object.entries(MOVE_IN_PERMISSIONS).filter(([key]) => !has.has(key)).map(([, label]) => label)
  return {
    manage: has.has('MANAGE_BOOKINGS'),
    collect: has.has('COLLECT_RENT'),
    verify: role === 'PROPERTY_MANAGER' && has.has('VERIFY_PAYMENTS'),
    moveIn: missing.length === 0,
    missing,
  }
}

// Payment records use ONLINE for bank transfers.
export const paymentMethodFor = (method) => ({ CASH: 'CASH', UPI: 'UPI', BANK_TRANSFER: 'ONLINE', OTHER: 'CASH' })[method] || 'CASH'
