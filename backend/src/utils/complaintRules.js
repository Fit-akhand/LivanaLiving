// How long a complaint may take, and when it is late.
const HOUR = 60 * 60 * 1000
export const HOURS_TO_FIX = { URGENT: 4, HIGH: 24, MEDIUM: 48, LOW: 72 }
export const WAITING_ON_US = ['OPEN', 'ASSIGNED', 'IN_PROGRESS']

export const dueBy = (complaint) =>
  new Date(new Date(complaint.clockFrom || complaint.createdAt).getTime() + (HOURS_TO_FIX[complaint.priority] || HOURS_TO_FIX.MEDIUM) * HOUR)

// "2 days", "5 hours", "20 minutes": the biggest whole unit.
export const spell = (ms) => {
  const say = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`
  if (ms >= 24 * HOUR) return say(Math.floor(ms / (24 * HOUR)), 'day')
  if (ms >= HOUR) return say(Math.floor(ms / HOUR), 'hour')
  return say(Math.max(1, Math.floor(ms / 60000)), 'minute')
}

// `late` says how late ("2 days") or null; `left` how long is still left.
export const timing = (complaint, now = new Date()) => {
  if (!WAITING_ON_US.includes(complaint.status)) return { dueBy: null, late: null, left: null }
  const due = dueBy(complaint)
  const ms = now - due
  return { dueBy: due, late: ms > 0 ? spell(ms) : null, left: ms > 0 ? null : spell(-ms) }
}

// The same rule as a database filter.
export const lateFilter = (now = new Date()) => ({
  status: { $in: WAITING_ON_US },
  $or: Object.entries(HOURS_TO_FIX).flatMap(([priority, hours]) => {
    const before = new Date(now.getTime() - hours * HOUR)
    return [{ priority, clockFrom: { $lt: before } }, { priority, clockFrom: null, createdAt: { $lt: before } }]
  }),
})
