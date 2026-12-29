// Rent reminders: the daily automatic ones and those sent by hand. Both go through sendOne(), so nobody gets more
// than one a day and the wording is always the same.
import Payment from '../models/Payment.js'
import ReminderDay from '../models/ReminderDay.js'
import MessageLog from '../models/MessageLog.js'
import RentDue from '../models/RentDue.js'
import Tenant from '../models/Tenant.js'
import { PERMISSIONS } from '../constants/permissions.js'
import { deliver, getSettings } from '../messaging/deliveryService.js'
import { dayRange } from '../utils/moneyDates.js'
import { todayInIndia } from '../utils/passRules.js'
import { accessiblePropertyIds, checkPropertyAccess } from './access.js'
import { createNotifications } from './notificationService.js'
import { UNPAID } from './pendingService.js'

const DAY_MS = 24 * 60 * 60 * 1000
export const MAX_BY_HAND = 25
export const AT_ONCE = 8
const RENT_TYPES = ['RENT_REMINDER', 'RENT_OVERDUE']

const left = (due) => due.amount - (due.paidAmount || 0)
// Days until the due date in India: negative when it has passed.
export const daysUntil = (dueDate, today = todayInIndia()) => Math.round((new Date(todayInIndia(new Date(dueDate))) - new Date(today)) / DAY_MS)

// Does the work for each item, a few at a time. After `deadline` nothing new is begun; returns how many were left.
export const inBatches = async (items, work, { atOnce = AT_ONCE, deadline = Infinity } = {}) => {
  let next = 0
  const worker = async () => {
    while (next < items.length && Date.now() < deadline) await work(items[next++])
  }
  await Promise.all(Array.from({ length: Math.min(atOnce, items.length) }, worker))
  return items.length - next
}

// Sends one resident the reminder about one bill. Answers SENT, IN_APP (only in the app), FAILED or ALREADY.
export const sendOne = async ({ organization, settings, tenant, due, by = null, today = todayInIndia() }) => {
  // The claim comes first: a second send at the same moment stops here.
  const claim = await ReminderDay.create({ organization, tenant: tenant._id, day: today, by }).catch((error) => {
    if (error.code === 11000) return null
    throw error
  })
  if (!claim) return { result: 'ALREADY' }

  const diff = daysUntil(due.dueDate, today)
  const type = diff < 0 ? 'RENT_OVERDUE' : 'RENT_REMINDER'
  const balance = left(due)
  const vars = {
    name: tenant.name.split(' ')[0], property: due.property?.name || 'your PG', billingMonth: due.billingMonth,
    balance, dueDate: due.dueDate, daysLeft: diff, daysOverdue: -diff,
  }
  const results = await deliver({
    organization, property: due.property?._id || due.property, tenant: tenant._id, user: tenant.user || null, type, vars,
    to: { phone: tenant.phone, email: tenant.email }, byHand: Boolean(by),
  })

  let inApp = false
  if (settings.channels?.inApp !== false && tenant.user) {
    inApp = await createNotifications({
      recipients: [tenant.user], organization, property: due.property?._id || due.property, type,
      title: type === 'RENT_OVERDUE' ? 'Rent overdue' : 'Rent reminder',
      message: type === 'RENT_OVERDUE'
        ? `Your rent of ₹${balance} for ${due.billingMonth} is ${-diff} day(s) overdue.`
        : diff > 0 ? `Your rent of ₹${balance} for ${due.billingMonth} is due in ${diff} day(s).` : `Your rent of ₹${balance} for ${due.billingMonth} is due today.`,
      data: { dueId: due._id },
    }).then(() => true, () => false)
  }

  if (results.some((r) => r.status === 'SENT')) return { result: 'SENT' }
  if (inApp) return { result: 'IN_APP' }
  // Nothing reached them, so they may be tried again today.
  await ReminderDay.deleteOne({ _id: claim._id })
  return { result: 'FAILED', reason: results.find((r) => r.error)?.error || 'WhatsApp, SMS and e-mail are off, and they do not use the app.' }
}

const MAY_SEND = PERMISSIONS.COLLECT_RENT

// Who still owes rent, the one waiting longest first, and why somebody cannot be reminded now.
const owing = async ({ organization, propertyIds, tenantIds = null }) => {
  const dues = await RentDue.find({ organization, property: { $in: propertyIds }, status: { $in: UNPAID }, ...(tenantIds ? { tenant: { $in: tenantIds } } : {}) })
    .populate('property', 'name').sort({ dueDate: 1 }).lean()
  const ids = [...new Set(dues.map((d) => String(d.tenant)))]
  const today = todayInIndia()
  const { start, end } = dayRange(today)
  const [tenants, waiting, sent, logged] = await Promise.all([
    Tenant.find({ _id: { $in: ids }, status: { $ne: 'LEFT' } }).select('name phone email user').lean(),
    Payment.distinct('tenant', { organization, tenant: { $in: ids }, status: 'PENDING' }),
    ReminderDay.distinct('tenant', { tenant: { $in: ids }, day: today }),
    MessageLog.distinct('tenant', { organization, tenant: { $in: ids }, type: { $in: RENT_TYPES }, status: 'SENT', createdAt: { $gte: start, $lt: end } }),
  ])
  const [isWaiting, isSent] = [new Set(waiting.map(String)), new Set([...sent, ...logged].map(String))]
  return tenants.map((tenant) => {
    const own = dues.filter((d) => String(d.tenant) === String(tenant._id) && left(d) > 0)
    if (!own.length) return null
    const id = String(tenant._id)
    return {
      tenant, due: own[0], owed: own.reduce((sum, d) => sum + left(d), 0), bills: own.length, daysLate: Math.max(0, -daysUntil(own[0].dueDate, today)),
      blocked: isWaiting.has(id) ? 'PAYMENT_WAITING' : isSent.has(id) ? 'ALREADY' : null,
    }
  }).filter(Boolean).sort((a, b) => b.daysLate - a.daysLate || a.tenant.name.localeCompare(b.tenant.name))
}

export const listToRemind = async ({ user, propertyId }) => {
  if (propertyId) await checkPropertyAccess({ user, propertyId, permission: MAY_SEND })
  const propertyIds = propertyId ? [propertyId] : await accessiblePropertyIds(user, MAY_SEND)
  if (!propertyIds.length) throw Object.assign(new Error('You do not have permission to send reminders.'), { statusCode: 403 })
  const rows = await owing({ organization: user.organization, propertyIds })
  return {
    most: MAX_BY_HAND,
    residents: rows.map((r) => ({
      _id: r.tenant._id, name: r.tenant.name, property: r.due.property?.name || null, owed: r.owed, bills: r.bills,
      dueDate: r.due.dueDate, daysLate: r.daysLate, usesApp: Boolean(r.tenant.user), blocked: r.blocked,
    })),
  }
}

export const sendByHand = async ({ user, tenantIds }) => {
  const propertyIds = await accessiblePropertyIds(user, MAY_SEND)
  const settings = await getSettings(user.organization)
  const rows = await owing({ organization: user.organization, propertyIds, tenantIds })
  const found = new Map(rows.map((r) => [String(r.tenant._id), r]))
  const results = []
  await inBatches([...new Set(tenantIds.map(String))], async (id) => {
    const row = found.get(id)
    const answer = !row ? { result: 'NOTHING_OWED' }
      : row.blocked ? { result: row.blocked }
        : await sendOne({ organization: user.organization, settings, tenant: row.tenant, due: row.due, by: user._id }).catch((error) => ({ result: 'FAILED', reason: error.message }))
    results.push({ _id: id, name: row?.tenant.name || null, ...answer })
  })
  return { results }
}
