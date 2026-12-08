// Money is counted by the calendar in India, whatever time zone the server runs in.
import { todayInIndia } from './passRules.js'

const midnight = (day) => new Date(`${day}T00:00:00+05:30`)

export const currentMonth = (now = new Date()) => todayInIndia(now).slice(0, 7)

// From the first moment of the month up to, not including, the first moment of the next one.
export const monthRange = (month = currentMonth()) => {
  const [year, number] = month.split('-').map(Number)
  const next = number === 12 ? `${year + 1}-01` : `${year}-${String(number + 1).padStart(2, '0')}`
  return { start: midnight(`${month}-01`), end: midnight(`${next}-01`) }
}

export const dayRange = (day = todayInIndia()) => {
  const start = midnight(day)
  return { start, end: new Date(start.getTime() + 24 * 60 * 60 * 1000) }
}

// From the start of the first day up to the end of the last one, both included.
export const periodRange = (from, to) => ({ start: midnight(from), end: dayRange(to).end })

const total = (rows) => rows.reduce((sum, row) => sum + row.amount, 0)

// Expenses grouped by the day they were spent, newest day first.
export const groupByDay = (expenses) => {
  const days = new Map()
  for (const expense of expenses) {
    const date = todayInIndia(new Date(expense.expenseDate))
    if (!days.has(date)) days.set(date, [])
    days.get(date).push(expense)
  }
  return [...days.entries()]
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([date, items]) => ({ date, total: total(items), count: items.length, items }))
}

export const byCategory = (expenses) => {
  const sums = new Map()
  for (const e of expenses) sums.set(e.category, (sums.get(e.category) || 0) + e.amount)
  return [...sums.entries()].map(([category, amount]) => ({ category, total: amount })).sort((a, b) => b.total - a.total)
}
