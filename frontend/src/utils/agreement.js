import { plusDays } from './dates'

// The same day some months later; the 31st becomes the last day of a shorter month.
export const addMonthsToDay = (day, months) => {
  const [year, month, date] = day.split('-').map(Number)
  const first = new Date(Date.UTC(year, month - 1 + months, 1))
  const lastDay = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate()
  first.setUTCDate(Math.min(date, lastDay))
  return first.toISOString().slice(0, 10)
}

// An agreement of N months ends the day before that day N months later. The server works it out the same way.
export const agreementEndDay = (startDay, months) => (startDay && Number(months) > 0 ? plusDays(addMonthsToDay(startDay, Number(months)), -1) : '')
