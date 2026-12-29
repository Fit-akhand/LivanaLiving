// Who eats what: a resident says up to 7 days ahead which meals they will not eat, the kitchen sees the count.
import Allocation from '../models/Allocation.js'
import MealSkip from '../models/MealSkip.js'
import Tenant from '../models/Tenant.js'
import { MENU_DAYS, MENU_MEALS } from '../models/FoodMenu.js'
import { addDays, todayInIndia } from '../utils/passRules.js'
import { checkPropertyAccess, createError, tenantForUser } from './access.js'
import { findMenu } from './foodMenuService.js'

export const DAYS_AHEAD = 7
const weekday = (day) => MENU_DAYS[(new Date(day).getUTCDay() + 6) % 7]

// Before the day begins, and not more than a week ahead.
export const dayProblem = (day, today = todayInIndia()) => {
  if (day <= today) return 'Choose a day from tomorrow. Today can no longer be changed.'
  if (day > addDays(today, DAYS_AHEAD)) return `You can choose up to ${DAYS_AHEAD} days ahead.`
  return null
}

const served = (menu) => MENU_MEALS.filter((m) => (menu.meals?.length ? menu.meals : MENU_MEALS).includes(m))

export const myMeals = async (user) => {
  const tenant = await tenantForUser(user)
  const today = todayInIndia()
  const [menu, rows] = await Promise.all([
    findMenu(tenant.property._id),
    MealSkip.find({ tenant: tenant._id, day: { $gt: today, $lte: addDays(today, DAYS_AHEAD) } }).lean(),
  ])
  return {
    meals: served(menu),
    days: Array.from({ length: DAYS_AHEAD }, (_, i) => addDays(today, i + 1)).map((day) => ({
      day,
      skip: rows.find((r) => r.day === day)?.meals || [],
      items: Object.fromEntries((menu.entries || []).filter((e) => e.day === weekday(day)).map((e) => [e.meal, e.items])),
    })),
  }
}

export const saveMyMeals = async (user, { day, skip }) => {
  const tenant = await tenantForUser(user)
  if (tenant.status === 'LEFT') throw createError('You have moved out.', 400)
  const problem = dayProblem(day)
  if (problem) throw createError(problem, 400)
  const meals = MENU_MEALS.filter((m) => skip.includes(m))
  const save = () => MealSkip.updateOne({ tenant: tenant._id, day }, { $set: { organization: tenant.organization, property: tenant.property._id, meals } }, { upsert: true })
  // Two taps at once can both try to add the row; the second then finds it.
  await save().catch((error) => { if (error.code !== 11000) throw error; return save() })
  return { day, skip: meals }
}

// How many eat each meal on one day (tomorrow unless another day is asked), and who does not.
export const mealCount = async ({ user, propertyId, day }) => {
  await checkPropertyAccess({ user, propertyId })
  const today = todayInIndia()
  const on = day || addDays(today, 1)
  if (on < today || on > addDays(today, DAYS_AHEAD)) throw createError(`Choose today or one of the next ${DAYS_AHEAD} days.`, 400)

  const stays = await Allocation.find({ property: propertyId, status: 'ACTIVE' }).select('tenant startDate').populate('room', 'roomNumber').lean()
  const people = await Tenant.find({ _id: { $in: stays.map((s) => s.tenant) }, status: { $ne: 'LEFT' } }).select('name expectedMoveOutDate').lean()
  const living = people.filter((t) => {
    const stay = stays.find((s) => String(s.tenant) === String(t._id))
    if (todayInIndia(new Date(stay.startDate)) > on) return false // not moved in yet
    const leaves = t.expectedMoveOutDate ? todayInIndia(new Date(t.expectedMoveOutDate)) : null
    // Gone by that day. Someone still here after their date keeps eating.
    return !(leaves && leaves >= today && leaves < on)
  })
  const [menu, rows] = await Promise.all([findMenu(propertyId), MealSkip.find({ tenant: { $in: living.map((t) => t._id) }, day: on }).lean()])
  const skips = new Map(rows.map((r) => [String(r.tenant), r.meals]))
  const roomOf = new Map(stays.map((s) => [String(s.tenant), s.room?.roomNumber || null]))
  return {
    day: on,
    residents: living.length,
    meals: served(menu).map((meal) => {
      const away = living.filter((t) => skips.get(String(t._id))?.includes(meal))
      return {
        meal,
        eating: living.length - away.length,
        notEating: away.map((t) => ({ _id: t._id, name: t.name, room: roomOf.get(String(t._id)) })).sort((a, b) => a.name.localeCompare(b.name)),
        items: (menu.entries || []).find((e) => e.day === weekday(on) && e.meal === meal)?.items || '',
      }
    }),
  }
}
