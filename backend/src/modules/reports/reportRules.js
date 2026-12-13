// Plain rules behind the Reports screen, kept apart from the database so they can be tested on their own.
import { addDays } from '../../utils/passRules.js'

// The months up to and including `month`, oldest first.
export const monthsUpTo = (month, size = 6) => {
  const [year, number] = month.split('-').map(Number)
  return Array.from({ length: size }, (_, i) => new Date(Date.UTC(year, number - size + i, 1)).toISOString().slice(0, 7))
}

export const previousMonth = (month) => monthsUpTo(month, 2)[0]

export const rentState = ({ amount, paid, overdue }) => (paid >= amount ? 'PAID' : overdue ? 'OVERDUE' : paid > 0 ? 'PARTIAL' : 'UNPAID')

export const endingGroupFor = (end, today) => {
  if (!end) return 'NO_DATE'
  if (end < today) return 'ENDED'
  if (end <= addDays(today, 30)) return 'IN_30'
  if (end <= addDays(today, 60)) return 'IN_60'
  return 'LATER'
}

// Whole days between two days written YYYY-MM-DD (b − a).
export const daysBetween = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000)

// How late unpaid rent is: 1–7 days, 8–30 days, or more than 30 days. Not late yet gives null.
export const LATE_GROUPS = ['LATE_7', 'LATE_30', 'LATE_MORE']
export const lateGroupFor = (daysLate) => {
  if (!(daysLate > 0)) return null
  if (daysLate <= 7) return 'LATE_7'
  if (daysLate <= 30) return 'LATE_30'
  return 'LATE_MORE'
}
