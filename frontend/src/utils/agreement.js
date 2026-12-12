import { plusDays } from './dates'

// Move in on day 1..14 -> cycle "1 to 7" (due on the 1st). Day 15..31 -> cycle "15 to 20" (due on the 15th).
export const cycleDayFor = (day) => {
  const d = Number(String(day || '').slice(8, 10))
  return d >= 15 ? 15 : 1
}

export const rentCycleFor = (day) => {
  if (!day) return { cycle: '1 to 7', dueDay: 1, label: '1 to 7 (due on the 1st)' }
  const dueDay = cycleDayFor(day)
  return dueDay === 1
    ? { cycle: '1 to 7', dueDay: 1, label: '1 to 7 (due on the 1st)' }
    : { cycle: '15 to 20', dueDay: 15, label: '15 to 20 (due on the 15th)' }
}

export const cycleStartOf = (day) => `${String(day).slice(0, 7)}-${cycleDayFor(day) === 1 ? '01' : '15'}`

// The same day some months later; the 31st becomes the last day of a shorter month.
export const addMonthsToDay = (day, months) => {
  const [year, month, date] = day.split('-').map(Number)
  const first = new Date(Date.UTC(year, month - 1 + months, 1))
  const lastDay = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate()
  first.setUTCDate(Math.min(date, lastDay))
  return first.toISOString().slice(0, 10)
}

// End date = cycle start + N months - 1 day. The server works it out the same way.
export const agreementEndDay = (startDay, months) =>
  startDay && Number(months) > 0 ? plusDays(addMonthsToDay(cycleStartOf(startDay), Number(months)), -1) : ''
