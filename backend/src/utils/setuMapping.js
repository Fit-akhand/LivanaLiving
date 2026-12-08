// Turns what Setu returns into the fields of our ID form. Only what the form needs is passed on.
import { properName } from './licenceRules.js'

const text = (value) => String(value ?? '').replace(/\s+/g, ' ').trim()

// Setu sends the date of birth as DD-MM-YYYY; the form wants YYYY-MM-DD.
export const isoDate = (value) => {
  const match = /^(\d{2})[-/](\d{2})[-/](\d{4})$/.exec(text(value))
  if (!match) return null
  const [, day, month, year] = match
  const iso = `${year}-${month}-${day}`
  const date = new Date(`${iso}T00:00:00Z`)
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(iso) ? iso : null
}

const ADDRESS_ORDER = ['house', 'street', 'landmark', 'locality', 'vtc', 'postOffice', 'subDistrict', 'district', 'state', 'pin']

export const addressLine = (address = {}) => {
  const parts = []
  for (const key of ADDRESS_ORDER) {
    const part = text(address?.[key])
    // The same place is often given as locality, village and post office.
    if (part && !parts.some((p) => p.toLowerCase() === part.toLowerCase())) parts.push(part)
  }
  return parts.join(', ').slice(0, 400)
}

// "S/O Ram Kumar" and "D/O: Ram Kumar" name the father. "W/O" and "C/O" do not say who it is.
export const fatherFrom = (careOf) => {
  const match = /^\s*[SD]\s*\/\s*O\b[\s:.,-]*(.+)$/i.exec(String(careOf ?? ''))
  return match ? properName(match[1]).slice(0, 100) : ''
}

const GENDERS = { M: 'MALE', F: 'FEMALE', T: 'OTHER', MALE: 'MALE', FEMALE: 'FEMALE', TRANSGENDER: 'OTHER' }

const photoUrl = (value) => {
  const data = String(value ?? '').replace(/\s/g, '')
  if (data.startsWith('data:image/')) return data
  if (data.length < 100 || !/^[A-Za-z0-9+/]+=*$/.test(data)) return null
  return `data:image/${data.startsWith('iVBOR') ? 'png' : 'jpeg'};base64,${data}`
}

const filled = (object) => Object.fromEntries(Object.entries(object).filter(([, value]) => value))

export const personFromAadhaar = (aadhaar = {}) => {
  const last4 = text(aadhaar.maskedNumber).replace(/\D/g, '').slice(-4)
  return {
    ...filled({
      name: properName(aadhaar.name).slice(0, 100),
      gender: GENDERS[text(aadhaar.gender).toUpperCase()],
      photo: photoUrl(aadhaar.photo),
    }),
    // Aadhaar numbers arrive masked, so only the last four digits ever reach this app.
    papers: filled({
      dateOfBirth: isoDate(aadhaar.dateOfBirth),
      permanentAddress: addressLine(aadhaar.address),
      fatherName: fatherFrom(aadhaar.address?.careOf),
      idType: 'AADHAAR',
      idNumber: last4.length === 4 ? last4 : '',
    }),
  }
}
