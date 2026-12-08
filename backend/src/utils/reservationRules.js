import { addDays, todayInIndia } from './passRules.js'

export const MAX_DAYS_AHEAD = 60

export const moveInProblem = (day, today = todayInIndia()) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(day || '')) || Number.isNaN(Date.parse(day)) || new Date(day).toISOString().slice(0, 10) !== day) return 'Choose the day you want to move in.'
  if (day < today) return 'The move-in date cannot be in the past.'
  if (day > addDays(today, MAX_DAYS_AHEAD)) return `Beds can be reserved up to ${MAX_DAYS_AHEAD} days ahead. For a later date, please send an enquiry.`
  return null
}

export const audienceProblem = (audience, gender) => {
  if (audience === 'BOYS' && gender !== 'MALE') return 'This property is for boys. Please call us if you have a question.'
  if (audience === 'GIRLS' && gender !== 'FEMALE') return 'This property is for girls. Please call us if you have a question.'
  return null
}

// More people must not pay than there are beds to give.
export const bedsStillOpen = (free, waiting) => Math.max(0, (free || 0) - (waiting || 0))

// Online reservation works only when the owner switched it on, set an amount and gave a UPI ID.
export const reservationOpen = (listing, payment) =>
  Boolean(listing?.published && listing?.reserveEnabled && listing?.reserveAmount > 0 && payment?.isEnabled !== false && payment?.upiId)
