// Managers are employees too. Each has one employee record, linked to their sign-in: shown at every property
// they look after, with the salary kept at one of them, so it is counted once.
import Employee from '../models/Employee.js'
import PropertyManagerAssignment from '../models/PropertyManagerAssignment.js'
import User from '../models/User.js'
import { todayInIndia } from '../utils/passRules.js'

const lastTen = (phone) => String(phone || '').replace(/\D/g, '').slice(-10)

// What would be done for one manager, without doing it.
export const planForManager = async (managerId) => {
  const user = await User.findOne({ _id: managerId, role: 'PROPERTY_MANAGER' }).select('name phone organization').lean()
  if (!user?.organization) return { action: 'NONE' }
  const places = await PropertyManagerAssignment.find({ manager: user._id, status: { $ne: 'REMOVED' } }).sort({ assignedAt: 1, _id: 1 }).select('property assignedAt').lean()
  const ids = places.map((p) => p.property)
  const others = (home) => ids.filter((p) => String(p) !== String(home))

  const own = await Employee.findOne({ user: user._id })
  if (own) {
    const worksAt = others(own.property)
    const same = own.isManager && own.worksAt.map(String).sort().join() === worksAt.map(String).sort().join()
    return same ? { action: 'NONE', user } : { action: 'UPDATE', user, employee: own, set: { isManager: true, worksAt } }
  }
  if (!ids.length) return { action: 'NONE', user }

  // Already written down by hand, without the link: the same phone number, one person.
  const phone = lastTen(user.phone)
  const alike = phone.length === 10
    ? (await Employee.find({ organization: user.organization, user: null, status: 'ACTIVE', phone: { $ne: null } })).filter((e) => lastTen(e.phone) === phone)
    : []
  if (alike.length === 1) return { action: 'LINK', user, employee: alike[0], set: { user: user._id, isManager: true, worksAt: others(alike[0].property) } }

  return {
    action: 'ADD', user,
    create: {
      organization: user.organization, property: ids[0], worksAt: others(ids[0]), user: user._id, isManager: true,
      name: user.name, phone: user.phone || null, designation: 'Manager', salary: null, joinDate: todayInIndia(places[0].assignedAt || new Date()),
    },
  }
}

export const applyPlan = async (plan) => {
  if (plan.action === 'ADD') {
    // Two at the same moment: the second one finds the first.
    return Employee.findOneAndUpdate({ user: plan.user._id }, { $setOnInsert: plan.create }, { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true, runValidators: true })
  }
  if (plan.set) return Employee.findByIdAndUpdate(plan.employee._id, { $set: plan.set }, { returnDocument: 'after' })
  return null
}

// Called after a manager is added to, moved or taken off a property. It must never stop that itself.
export const syncManagerEmployee = async (managerId) => {
  try {
    return await applyPlan(await planForManager(managerId))
  } catch (error) {
    console.error('[manager as employee] could not update:', error.message)
    return null
  }
}
