// A licence agreement must be complete before it is made: no blank lines, no half names.
import { placeholdersIn } from './documentText.js'

// "RAJESH singh" typed in a hurry reads "Rajesh Singh" in the agreement. Mixed case is left as typed.
export const properName = (value) =>
  String(value || '')
    .trim()
    .replace(/\s+/g, ' ')
    .split(' ')
    .map((word) => (word === word.toLowerCase() || word === word.toUpperCase() ? word.toLowerCase().replace(/(^|[.'-])([a-zÀ-ɏ])/g, (_, before, letter) => before + letter.toUpperCase()) : word))
    .join(' ')

// A first name and a last name, neither of them only an initial. Names in any script count.
export const isFullName = (value) => {
  const words = String(value || '').trim().split(/\s+/).filter(Boolean)
  const long = (word) => word.replace(/[^\p{L}\p{M}]/gu, '').length > 1
  return words.length > 1 && long(words[0]) && long(words[words.length - 1])
}

export const relationWords = (gender) => ({ MALE: 'son of', FEMALE: 'daughter of' })[gender] || 'child of'

export const PERSON_NAMES = { tenantName: 'Resident’s full name', fatherName: 'Father’s full name', motherName: 'Mother’s full name' }

// What is still needed about the person before they can move in. `details` are their ID details.
export const missingPersonDetails = ({ name, gender, details = {} }) => {
  const missing = []
  const names = { tenantName: name, fatherName: details.fatherName, motherName: details.motherName }
  for (const [key, label] of Object.entries(PERSON_NAMES)) {
    if (!String(names[key] || '').trim()) missing.push(label)
    else if (!details.singleNameOk && !isFullName(names[key])) missing.push(`${label} (first and last name)`)
  }
  if (!gender) missing.push('Gender')
  if (!String(details.permanentAddress || '').trim()) missing.push('Permanent address')
  if (!details.idType) missing.push('ID type')
  if (!details.idLast4) missing.push('ID number')
  return missing
}

// Everything the wording asks for that has no value, plus names that are not full names.
export const agreementGaps = ({ body, values, labels = {}, singleNameOk = false }) => {
  const gaps = []
  for (const key of placeholdersIn(body)) {
    const value = values[key]
    const label = PERSON_NAMES[key] || labels[key]
    if (value === undefined || value === null) gaps.push({ key, label: label || `Unknown field {{${key}}} in your agreement wording` })
    else if (PERSON_NAMES[key] && !singleNameOk && !isFullName(value)) gaps.push({ key, label: `${label} (first and last name)` })
  }
  return gaps
}
