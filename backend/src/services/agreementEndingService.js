import Notification from '../models/Notification.js'
import Organization from '../models/Organization.js'
import Property from '../models/Property.js'
import PropertyManagerAssignment from '../models/PropertyManagerAssignment.js'
import Tenant from '../models/Tenant.js'
import User from '../models/User.js'
import { PERMISSIONS } from '../constants/permissions.js'
import { deliver } from '../messaging/deliveryService.js'
import { createNotifications } from './notificationService.js'
import { addMonthsToDay, endingGroup, reminderDue } from '../utils/agreementDates.js'
import { todayInIndia } from '../utils/passRules.js'
import { accessiblePropertyIds, createError } from './access.js'

const longDate = (day) => new Date(`${day}T00:00:00Z`).toLocaleDateString('en-IN', { day: '2-digit', month: 'long', year: 'numeric', timeZone: 'UTC' })
const monthName = (day) => new Date(`${day.slice(0, 7)}-01T00:00:00Z`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' })

// Residents still living here whose agreement has ended or ends by the close of next month.
const endingResidents = async (filter, today) => {
  const tenants = await Tenant.find({ ...filter, status: { $ne: 'LEFT' }, agreementEndDate: { $ne: null } })
    .select('name phone email property status agreementEndDate expectedMoveOutDate agreementReminder')
    .sort({ agreementEndDate: 1 })
    .lean()
  return tenants
    .map((tenant) => {
      const endDay = todayInIndia(tenant.agreementEndDate)
      return { tenant, endDay, group: endingGroup(endDay, today) }
    })
    .filter((row) => row.group !== 'LATER')
}

export const countGroups = (rows) => ({
  ended: rows.filter((r) => r.group === 'ENDED').length,
  thisMonth: rows.filter((r) => r.group === 'THIS_MONTH').length,
  nextMonth: rows.filter((r) => r.group === 'NEXT_MONTH').length,
})

export const listEndingAgreements = async ({ user, propertyId }) => {
  const allowed = (await accessiblePropertyIds(user, PERMISSIONS.VIEW_TENANTS)).map(String)
  if (propertyId && !allowed.includes(String(propertyId))) throw createError('You are not assigned to this property.', 403)
  const property = propertyId || { $in: allowed }
  const today = todayInIndia()
  const scope = { organization: user.organization, property }
  const [rows, noDate, properties, asking] = await Promise.all([
    endingResidents(scope, today),
    Tenant.countDocuments({ ...scope, status: { $ne: 'LEFT' }, agreementEndDate: null }),
    Property.find({ organization: user.organization, _id: { $in: propertyId ? [propertyId] : allowed } }).select('name').lean(),
    // Residents who asked to stay longer, however far off their end date is. Someone on notice is leaving.
    Tenant.find({ ...scope, status: 'ACTIVE', 'extensionRequest.status': 'WAITING' })
      .select('name phone property agreementEndDate extensionRequest').sort({ 'extensionRequest.askedAt': 1 }).lean(),
  ])
  const names = new Map(properties.map((p) => [String(p._id), p.name]))

  return {
    today,
    counts: { ...countGroups(rows), noDate },
    requests: asking.map((tenant) => ({
      tenant: { _id: tenant._id, name: tenant.name, phone: tenant.phone },
      property: { _id: tenant.property, name: names.get(String(tenant.property)) || null },
      endDay: tenant.agreementEndDate ? todayInIndia(tenant.agreementEndDate) : null,
      months: tenant.extensionRequest.months,
      note: tenant.extensionRequest.note,
      askedAt: tenant.extensionRequest.askedAt,
    })),
    items: rows.map(({ tenant, endDay, group }) => ({
      tenant: { _id: tenant._id, name: tenant.name, phone: tenant.phone, status: tenant.status },
      property: { _id: tenant.property, name: names.get(String(tenant.property)) || null },
      endDay,
      group,
      leavingOn: tenant.status === 'NOTICE_PERIOD' && tenant.expectedMoveOutDate ? todayInIndia(tenant.expectedMoveOutDate) : null,
      // Only counts if it was about this end date, not an earlier agreement.
      toldOn: tenant.agreementReminder?.endDay === endDay ? todayInIndia(tenant.agreementReminder.at) : null,
    })),
  }
}

// One month before the end, each resident is told once. Someone who has already given notice is not asked.
export const sendAgreementReminders = async (organization, settings, now = new Date()) => {
  if (settings.agreements === false) return 0
  const today = todayInIndia(now)
  const org = await Organization.findById(organization).select('name owner email phone').lean()
  const owner = org?.owner ? await User.findById(org.owner).select('email phone').lean() : null
  const contact = [org?.email || owner?.email, org?.phone || owner?.phone].filter(Boolean).join(' or ')

  const tenants = await Tenant.find({
    organization,
    status: 'ACTIVE',
    agreementEndDate: { $gte: new Date(today), $lte: new Date(addMonthsToDay(today, 2)) },
  }).populate('property', 'name').lean()

  let told = 0
  for (const tenant of tenants) {
    const endDay = todayInIndia(tenant.agreementEndDate)
    if (!reminderDue(endDay, today) || tenant.agreementReminder?.endDay === endDay) continue

    const property = tenant.property?.name || 'your PG'
    const key = `agreement-end:${tenant._id}:${endDay}`
    const results = await deliver({
      organization, property: tenant.property?._id, tenant: tenant._id, user: tenant.user || null, type: 'AGREEMENT_ENDING',
      vars: { name: tenant.name.split(' ')[0], property, endDate: longDate(endDay), contact },
      to: { phone: tenant.phone, email: tenant.email }, dedupeKey: key,
    })
    let inApp = false
    if (settings.channels?.inApp !== false && tenant.user && !(await Notification.exists({ recipient: tenant.user, type: 'AGREEMENT_ENDING', 'data.key': key }))) {
      await createNotifications({
        recipients: [tenant.user], organization, property: tenant.property?._id, type: 'AGREEMENT_ENDING',
        title: 'Your agreement ends soon',
        message: `Your agreement ends on ${longDate(endDay)}. Please vacate the room by that date, or ask the management to extend your agreement (My stay → Ask to extend). If you are leaving, give notice under “My stay” and apply to adjust your security.`,
        data: { key },
      })
      inApp = true
    }
    const channels = results.filter((r) => r.status === 'SENT').map((r) => r.channel)
    // Marked only when something reached them, so switching messages on later still sends it.
    if (channels.length || inApp) {
      await Tenant.updateOne({ _id: tenant._id }, { $set: { agreementReminder: { endDay, at: now, channels: [...channels, ...(inApp ? ['IN_APP'] : [])] } } })
      told += 1
    }
  }
  return told
}

// Once a month the owner (all properties) and each manager (theirs) hear how many agreements are ending
// next month and how many have already ended.
export const sendAgreementSummary = async (organization, settings, now = new Date()) => {
  if (settings.agreements === false) return 0
  const today = todayInIndia(now)
  const org = await Organization.findById(organization).select('owner').lean()
  const properties = await Property.find({ organization, status: 'ACTIVE' }).select('_id').lean()
  const ids = properties.map((p) => p._id)
  const rows = await endingResidents({ organization, property: { $in: ids } }, today)
  if (!rows.length) return 0

  const assignments = await PropertyManagerAssignment.find({ property: { $in: ids }, status: 'ACTIVE' }).select('manager property permissions').lean()
  const scopes = new Map()
  if (org?.owner) scopes.set(String(org.owner), null) // null means every property
  for (const a of assignments) {
    if (!a.permissions?.includes(PERMISSIONS.VIEW_TENANTS)) continue
    const key = String(a.manager)
    if (scopes.get(key) === null) continue
    if (!scopes.has(key)) scopes.set(key, new Set())
    scopes.get(key).add(String(a.property))
  }
  const people = await User.find({ _id: { $in: [...scopes.keys()] }, isDemo: { $ne: true }, status: 'ACTIVE' }).select('name phone email').lean()

  let sent = 0
  for (const person of people) {
    const scope = scopes.get(String(person._id))
    const mine = scope ? rows.filter((r) => scope.has(String(r.tenant.property))) : rows
    const counts = countGroups(mine)
    if (!counts.ended && !counts.thisMonth && !counts.nextMonth) continue

    const nextMonth = monthName(addMonthsToDay(`${today.slice(0, 7)}-01`, 1))
    const key = `agreement-summary:${organization}:${person._id}:${today.slice(0, 7)}`
    const results = await deliver({
      organization, user: person._id, type: 'AGREEMENT_SUMMARY', vars: { ...counts, nextMonthName: nextMonth },
      to: { phone: person.phone, email: person.email }, dedupeKey: key,
    })
    if (settings.channels?.inApp !== false && !(await Notification.exists({ recipient: person._id, type: 'AGREEMENT_SUMMARY', 'data.key': key }))) {
      await createNotifications({
        recipients: [person._id], organization, type: 'AGREEMENT_SUMMARY', title: 'Agreements ending',
        message: `${counts.nextMonth} ending in ${nextMonth}, ${counts.thisMonth} more this month, ${counts.ended} already ended.`,
        data: { key },
      })
      sent += 1
    } else if (results.some((r) => r.status === 'SENT')) sent += 1
  }
  return sent
}
