import { formatINR } from './format'

// A price the owner has not given is never shown as a number.
export const ASK = 'Ask for price'

export const priceText = (value, unit = ' per bed / month') => (value > 0 ? `${formatINR(value)}${unit}` : ASK)

export const depositText = (value) => (value === null || value === undefined ? 'Ask us' : value === 0 ? 'No deposit' : formatINR(value))

// A { min, max, missing } range from the API, in words.
export const priceRangeText = (range, unit = ' per bed / month') => {
  if (!range?.min) return ASK
  if (range.max > range.min) return `${formatINR(range.min)} – ${formatINR(range.max)}${unit}`
  // Some rooms have no price yet, so this one is only where prices start.
  return `${range.missing ? 'From ' : ''}${formatINR(range.min)}${unit}`
}

export const depositRangeText = (range) => {
  if (!range || range.min === null) return 'Ask us'
  if (range.max > range.min) return `${depositText(range.min)} – ${formatINR(range.max)}`
  return `${range.missing ? 'From ' : ''}${depositText(range.min)}`
}
