// Cash with managers: how much each should be holding, and what they gave to the owner.
import CashBook from '../models/CashBook.js'
import CashHandover from '../models/CashHandover.js'
import Property from '../models/Property.js'
import PropertyManagerAssignment from '../models/PropertyManagerAssignment.js'
import User from '../models/User.js'
import { todayInIndia } from '../utils/passRules.js'
import { createError, isOwner, notifyStaff } from './access.js'
import { recordChange } from './changeLogService.js'
import { moneyMoves, round2, sumOf } from './moneyMoves.js'
import { createNotifications } from './notificationService.js'
import { saveOnce } from './saveOnce.js'

const rupees = (n) => `₹${Number(n).toLocaleString('en-IN')}`
const dmy = (day) => `${day.slice(8, 10)}/${day.slice(5, 7)}/${day.slice(0, 4)}`

const movesOf = (book, to = todayInIndia()) =>
  to < book.startDay ? [] : moneyMoves({ organization: book.organization, userIds: [book.manager], from: book.startDay, to, cashOnly: true })

// Where a manager's cash stands: start + taken − spent − given back − received by the owner.
const standing = (book, moves, handovers) => {
  const taken = sumOf(moves.filter((m) => !m.out))
  const spent = sumOf(moves.filter((m) => m.kind === 'EXPENSE'))
  const givenBack = sumOf(moves.filter((m) => m.out && m.kind !== 'EXPENSE'))
  const handedOver = sumOf(handovers.filter((h) => h.status === 'RECEIVED'))
  const waiting = sumOf(handovers.filter((h) => h.status === 'WAITING'))
  return { start: book.startAmount, taken, spent, givenBack, handedOver, waiting, inHand: round2(book.startAmount + taken - spent - givenBack - handedOver) }
}

const managerOf = async (organization, managerId) => {
  const manager = await User.findOne({ _id: managerId, organization, role: 'PROPERTY_MANAGER' }).select('name status').lean()
  if (!manager) throw createError('Manager not found.', 404)
  return manager
}

// The owner may ask about anyone; a manager only about themself.
const whoseBook = (user, managerId) => {
  if (isOwner(user)) {
    if (!managerId) throw createError('Choose the manager.', 400)
    return managerId
  }
  if (managerId && String(managerId) !== String(user._id)) throw createError('You can only see your own cash.', 403)
  return user._id
}
const ownerOnly = (user) => { if (!isOwner(user)) throw createError('Only the owner can do this.', 403) }

// The owner's list: every manager working now, and anyone who left but still holds cash.
export const listCash = async (user) => {
  ownerOnly(user)
  const { organization } = user
  const [managers, books, handovers] = await Promise.all([
    User.find({ organization, role: 'PROPERTY_MANAGER' }).select('name status').sort({ name: 1 }).lean(),
    CashBook.find({ organization }).lean(),
    CashHandover.find({ organization, status: { $ne: 'REFUSED' } }).lean(),
  ])
  const working = new Set((await PropertyManagerAssignment.find({ manager: { $in: managers.map((m) => m._id) }, status: 'ACTIVE' }).distinct('manager')).map(String))
  const people = await Promise.all(managers.map(async (m) => {
    const key = String(m._id)
    const left = m.status !== 'ACTIVE' || !working.has(key)
    const book = books.find((b) => String(b.manager) === key)
    if (!book) return left ? null : { _id: m._id, name: m.name, left, started: false }
    const sums = standing(book, await movesOf(book), handovers.filter((h) => String(h.manager) === key))
    if (left && !sums.inHand && !sums.waiting) return null
    return { _id: m._id, name: m.name, left, started: true, startDay: book.startDay, ...sums }
  }))
  const shown = people.filter(Boolean)
  const waiting = handovers.filter((h) => h.status === 'WAITING').sort((a, b) => a.createdAt - b.createdAt)
    .map((h) => ({ _id: h._id, manager: h.manager, name: managers.find((m) => String(m._id) === String(h.manager))?.name || '—', amount: h.amount, day: h.day, note: h.note }))
  return { people: shown, waiting, totalInHand: round2(shown.reduce((t, p) => t + (p.inHand || 0), 0)) }
}

// One person's cash book, with the entries of one month.
export const getCashBook = async ({ user, managerId = null, month = todayInIndia().slice(0, 7) }) => {
  const id = whoseBook(user, managerId)
  const manager = await managerOf(user.organization, id)
  const book = await CashBook.findOne({ manager: id, organization: user.organization }).lean()
  if (!book) return { manager: { _id: manager._id, name: manager.name }, started: false }
  const [moves, handovers] = await Promise.all([movesOf(book), CashHandover.find({ manager: id }).sort({ day: -1, createdAt: -1 }).lean()])
  const inMonth = (row) => row.day.slice(0, 7) === month
  const names = new Map((await Property.find({ organization: user.organization }).select('name').lean()).map((p) => [String(p._id), p.name]))
  const entries = [
    ...moves.filter(inMonth).map(({ key, day, kind, out, amount, name, note, category, otherType, property, link }) => ({ key, day, kind, out, amount, name, note, category, otherType, link, propertyName: names.get(property) || null })),
    ...handovers.filter((h) => inMonth(h) && h.status === 'RECEIVED').map((h) => ({ key: `handover:${h._id}`, day: h.day, kind: 'HANDOVER', out: true, amount: h.amount, name: null, note: h.note, link: null, propertyName: null })),
  ].sort((a, b) => b.day.localeCompare(a.day))
  return {
    manager: { _id: manager._id, name: manager.name }, started: true, startDay: book.startDay, startedByName: book.startedByName, month,
    ...standing(book, moves, handovers), entries,
    handovers: handovers.filter((h) => h.status === 'WAITING' || inMonth(h)).map(({ _id, amount, day, note, status, byName, decidedByName, decidedAt, reason }) => ({ _id, amount, day, note, status, byName, decidedByName, decidedAt, reason })),
  }
}

// Start counting, or put right the day and amount it started from.
export const startCounting = async ({ user, managerId, day, amount }) => {
  ownerOnly(user)
  if (day > todayInIndia()) throw createError('The day cannot be after today.', 400)
  const manager = await managerOf(user.organization, managerId)
  if (await CashHandover.exists({ manager: managerId, status: { $ne: 'REFUSED' }, day: { $lt: day } })) throw createError('Cash was already handed over before that day. Choose an earlier day.', 409)
  const before = await CashBook.findOneAndUpdate(
    { manager: managerId, organization: user.organization },
    { $set: { startDay: day, startAmount: amount, startedByName: user.name || null } },
    { upsert: true, returnDocument: 'before', setDefaultsOnInsert: true }
  )
  await recordChange({ user, area: 'OTHER', subject: manager.name, action: `Cash of ${manager.name} is counted from ${dmy(day)}, starting with ${rupees(amount)}${before ? ` (it was ${dmy(before.startDay)}, ${rupees(before.startAmount)})` : ''}.` })
  return getCashBook({ user, managerId })
}

// A manager writes what they gave; the owner's own entry is confirmed at once.
export const handOver = async ({ user, managerId = null, amount, day, note = null, key = null }) => {
  const owner = isOwner(user)
  const id = whoseBook(user, managerId)
  const manager = await managerOf(user.organization, id)
  if (day > todayInIndia()) throw createError('The day cannot be after today.', 400)

  const { result, repeated } = await saveOnce({
    user, key, action: 'CASH_HANDOVER', payload: { id: String(id), amount, day, note },
    work: async (session) => {
      // Taking the next turn makes a second handover at the same moment wait, and then see this one.
      const book = await CashBook.findOneAndUpdate({ manager: id, organization: user.organization }, { $inc: { turn: 1 } }, { session, returnDocument: 'after' })
      if (!book) throw createError('Counting has not started for this manager yet.', 409)
      if (day < book.startDay) throw createError(`Cash is counted from ${dmy(book.startDay)}. Choose that day or a later one.`, 400)
      const earlier = await CashHandover.find({ manager: id, status: { $ne: 'REFUSED' } }).session(session).lean()
      if (earlier.some((h) => h.amount === amount && h.day === day && Date.now() - h.createdAt < 60_000)) throw createError('The same handover was saved less than a minute ago.', 409)
      const sums = standing(book, await movesOf(book), earlier)
      const free = round2(sums.inHand - sums.waiting)
      if (amount > free) throw createError(`Only ${rupees(Math.max(0, free))} is in hand${sums.waiting ? `, besides ${rupees(sums.waiting)} waiting to be confirmed` : ''}.`, 409)
      const [saved] = await CashHandover.create([{
        organization: user.organization, manager: id, amount, day, note, by: user._id, byName: user.name || null,
        ...(owner ? { status: 'RECEIVED', decidedByName: user.name || null, decidedAt: new Date() } : {}),
      }], { session })
      return saved
    },
  })
  if (!repeated) {
    const text = `${rupees(amount)} on ${dmy(day)}`
    if (owner) await tellManager(user, id, 'Cash received', `${user.name} wrote that you gave ${text}.`)
    else await notifyStaff({ organization: user.organization, property: null, type: 'GENERAL', title: 'Cash handed over', message: `${manager.name} says they gave you ${text}. Open Cash to confirm it.`, data: { link: '/cash' }, external: false })
  }
  return { handover: result }
}

const tellManager = (user, managerId, title, message) =>
  createNotifications({ recipients: [managerId], organization: user.organization, type: 'GENERAL', title, message, data: { link: '/cash' } }).catch((e) => console.error('[cash] notice failed:', e.message))

// "I received it" or "Not received". One already confirmed by mistake can still be marked as not received.
export const decideHandover = async ({ user, id, received, reason = null }) => {
  ownerOnly(user)
  if (!received && !reason) throw createError('Say why it was not received.', 400)
  const handover = await CashHandover.findOneAndUpdate(
    { _id: id, organization: user.organization, status: received ? 'WAITING' : { $in: ['WAITING', 'RECEIVED'] } },
    { $set: { status: received ? 'RECEIVED' : 'REFUSED', reason: received ? null : reason, decidedByName: user.name || null, decidedAt: new Date() } },
    { returnDocument: 'after' }
  )
  if (!handover) throw createError((await CashHandover.exists({ _id: id, organization: user.organization })) ? 'This handover was already answered.' : 'Handover not found.', 409)
  await tellManager(user, handover.manager, received ? 'Cash received' : 'Cash not received', `${user.name} ${received ? 'received' : 'did not receive'} ${rupees(handover.amount)} of ${dmy(handover.day)}.${received ? '' : ` Reason: ${reason}. It is still with you.`}`)
  return { handover }
}

// A manager's cash on one day, at all their properties: one person, one pocket. Null when nothing is counted
// yet. Cash given to the owner has left the pocket even while the answer is waiting, so it is not in what
// they should be able to count.
export const cashOfDay = async ({ organization, managerId, day }) => {
  const book = await CashBook.findOne({ manager: managerId, organization }).lean()
  if (!book || day < book.startDay) return null
  const [moves, handovers] = await Promise.all([movesOf(book, day), CashHandover.find({ manager: managerId, status: { $ne: 'REFUSED' }, day: { $lte: day } }).lean()])
  const on = (rows) => rows.filter((r) => r.day === day)
  const sums = standing(book, on(moves), on(handovers))
  const net = (rows, given) => rows.reduce((t, m) => t + (m.out ? -m.amount : m.amount), 0) - sumOf(given)
  const began = round2(book.startAmount + net(moves.filter((m) => m.day < day), handovers.filter((h) => h.day < day)))
  return {
    began, taken: sums.taken, spent: sums.spent, givenBack: sums.givenBack, handedOver: round2(sums.handedOver + sums.waiting), waiting: sums.waiting,
    expected: round2(book.startAmount + net(moves, handovers)),
  }
}
