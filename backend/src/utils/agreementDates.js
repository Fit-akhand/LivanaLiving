// When an agreement runs out, and which rent cycle a resident falls into.
// Dates are calendar days ("YYYY-MM-DD") in India.
import { addDays } from './passRules.js'

export const DEFAULT_AGREEMENT_MONTHS = 11

// Move in on day 1..14 -> cycle "1 to 7" (due on the 1st). Day 15..31 -> cycle "15 to 20" (due on the 15th).
export const cycleDayFor = (day) => {
  const d = Number(String(day).slice(8, 10))
  return d >= 15 ? 15 : 1
}

export const rentCycleFor = (day) => {
  const dueDay = cycleDayFor(day)
  return {
    cycle: dueDay === 1 ? '1 to 7' : '15 to 20',
    dueDay,
  }
}

export const cycleStartOf = (day) => `${String(day).slice(0, 7)}-${cycleDayFor(day) === 1 ? '01' : '15'}`

export const dueDayFromCycle = (cycle, day) => {
  if (cycle === '1 to 7' || cycle === '1_TO_7') return 1
  if (cycle === '15 to 20' || cycle === '15_TO_20') return 15
  return cycleDayFor(day)
}

// The same day some months later; the 31st becomes the last day of a shorter month.
export const addMonthsToDay = (day, months) => {
  const [year, month, date] = day.split('-').map(Number)
  const first = new Date(Date.UTC(year, month - 1 + months, 1))
  const lastDay = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate()
  first.setUTCDate(Math.min(date, lastDay))
  return first.toISOString().slice(0, 10)
}

// End date = cycle start + N months - 1 day.
// Example: moved in 5 Dec, 3 months -> ends 28 Feb. Moved in 20 Dec, 3 months -> ends 14 Mar.
export const agreementEndDay = (startDay, months = DEFAULT_AGREEMENT_MONTHS) =>
  addDays(addMonthsToDay(cycleStartOf(startDay), months), -1)

const nextMonthOf = (day) => addMonthsToDay(`${day.slice(0, 7)}-01`, 1).slice(0, 7)

// Where an end date stands today.
//   ENDED       the date has passed
//   NEXT_MONTH  ends in the coming calendar month
//   THIS_MONTH  ends in the rest of this month
//   LATER
export const endingGroup = (endDay, today) => {
  if (endDay < today) return 'ENDED'
  if (endDay.slice(0, 7) === today.slice(0, 7)) return 'THIS_MONTH'
  return endDay.slice(0, 7) === nextMonthOf(today) ? 'NEXT_MONTH' : 'LATER'
}

// The resident is told once, from one month before the end until the end.
export const reminderDue = (endDay, today) => endDay >= today && today >= addMonthsToDay(endDay, -1)
