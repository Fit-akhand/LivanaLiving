const pad = (n) => String(n).padStart(2, '0')

export const toText = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
export const todayText = () => toText(new Date())
export const thisMonth = () => todayText().slice(0, 7)
export const daysInMonth = (month) => {
  const [y, m] = month.split('-').map(Number)
  return new Date(y, m, 0).getDate()
}
export const monthLabel = (month) => {
  const [y, m] = month.split('-').map(Number)
  return new Date(y, m - 1, 1).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })
}
export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

// Calendar day in India, "YYYY-MM-DD", whatever the device's time zone is.
export const todayIndia = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date())
export const plusDays = (day, count) => {
  const d = new Date(`${day}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + count)
  return d.toISOString().slice(0, 10)
}

// Months to choose from, as { value: 'YYYY-MM', label: 'December 2026' }: some before and some after `center`,
// and always any month in `include` (for example the month already saved on a record).
export const monthOptions = ({ center = thisMonth(), before = 6, after = 12, include = [] } = {}) => {
  const [year, month] = center.split('-').map(Number)
  const values = new Set(include.filter(Boolean))
  for (let i = -before; i <= after; i += 1) values.add(new Date(Date.UTC(year, month - 1 + i, 1)).toISOString().slice(0, 7))
  return [...values].sort().map((value) => ({ value, label: monthLabel(value) }))
}
