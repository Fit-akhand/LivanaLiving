// Filling a person's ID form from official records, with their permission:
//   PAN      - the number is checked and the registered name comes back.
//   Aadhaar  - the person signs in to DigiLocker with their own OTP and agrees to share. An Aadhaar
//              number alone gives nothing, by law and by design.
import IdCheck from '../models/IdCheck.js'
import { PERMISSIONS } from '../constants/permissions.js'
import { properName } from '../utils/licenceRules.js'
import { personFromAadhaar } from '../utils/setuMapping.js'
import { checkPropertyAccess, createError } from './access.js'
import { setuConfigured, setuRequest } from './setuClient.js'

const PAN = /^[A-Z]{5}\d{4}[A-Z]$/
const REASON = 'Identity check of a new resident for the stay agreement'
const DAY = 24 * 60 * 60 * 1000

const allow = (user, propertyId) => checkPropertyAccess({ user, propertyId, permission: PERMISSIONS.MANAGE_BOOKINGS })

export const idCheckStatus = () => ({ pan: setuConfigured('pan'), aadhaar: setuConfigured('digilocker') })

export const verifyPan = async ({ user, propertyId, pan }) => {
  await allow(user, propertyId)
  const number = String(pan || '').replace(/\s/g, '').toUpperCase()
  if (!PAN.test(number)) throw createError('A PAN has 5 letters, 4 digits and 1 letter, like ABCDE1234F.', 400)

  const { status, body } = await setuRequest('pan', 'POST', '/api/verify/pan', { pan: number, consent: 'Y', reason: REASON })
  if (status === 404) throw createError('No PAN with this number was found.', 404)
  if (status >= 400) throw createError('Setu could not check this PAN. Try again, or type the details by hand.', 502)

  const data = body?.data || {}
  const name = data.full_name || [data.first_name, data.middle_name, data.last_name].filter(Boolean).join(' ')
  if (String(body?.verification).toLowerCase() !== 'success' || !name) throw createError('This PAN is not valid. Check the number on the card.', 422)

  return {
    name: properName(name).slice(0, 100),
    category: data.category || null,
    aadhaarLinked: data.aadhaar_seeding_status || null,
    papers: { idType: 'PAN', idNumber: number },
  }
}

// Where DigiLocker sends the person after they finish. Setu wants a public web address.
const redirectUrl = () =>
  process.env.SETU_REDIRECT_URL || `${String(process.env.FRONTEND_URL || 'http://localhost:5183').split(',')[0].trim().replace(/\/+$/, '')}/id-check/done`

export const startAadhaar = async ({ user, propertyId }) => {
  await allow(user, propertyId)
  const { status, body } = await setuRequest('digilocker', 'POST', '/api/digilocker/', { redirectUrl: redirectUrl() })
  if (status >= 400 || !body?.id || !/^https?:\/\//.test(body?.url || '')) {
    if (/redirect/i.test(JSON.stringify(body))) throw createError('Setu did not accept the return address. Set SETU_REDIRECT_URL on the server to your public website.', 502)
    throw createError('Setu could not start the Aadhaar check. Try again, or type the details by hand.', 502)
  }
  const until = new Date(body.validUpto)
  const expiresAt = Number.isNaN(until.getTime()) ? new Date(Date.now() + DAY) : new Date(Math.min(until.getTime(), Date.now() + DAY))
  await IdCheck.create({ organization: user.organization, property: propertyId, user: user._id, requestId: body.id, expiresAt })
  return { id: body.id, url: body.url, validUntil: expiresAt }
}

// Asked every few seconds until the person has finished on DigiLocker.
export const aadhaarResult = async ({ user, requestId }) => {
  const check = await IdCheck.findOne({ requestId, user: user._id, organization: user.organization, expiresAt: { $gt: new Date() } })
  if (!check) throw createError('This Aadhaar check has ended. Start it again.', 404)
  await allow(user, check.property)
  const path = `/api/digilocker/${encodeURIComponent(requestId)}`
  const finish = () => check.deleteOne()

  const state = await setuRequest('digilocker', 'GET', `${path}/status`)
  if (state.status === 404 || state.body?.status === 'revoked') {
    await finish()
    throw createError('This Aadhaar check has ended. Start it again.', 404)
  }
  if (state.status >= 400) throw createError('Setu could not be asked about this check. Try again.', 502)
  if (state.body?.status !== 'authenticated') return { state: 'WAITING' }

  const result = await setuRequest('digilocker', 'GET', `${path}/aadhaar`)
  const code = result.body?.error?.code
  if (code === 'aadhaar_not_linked' || code === 'aadhaar_not_available') {
    await finish()
    throw createError('Their DigiLocker account has no Aadhaar in it. Ask them to add it in DigiLocker, or type the details by hand.', 422)
  }
  if (result.status >= 400 || !result.body?.aadhaar?.name) throw createError('The Aadhaar details did not arrive. Try again, or type them by hand.', 502)

  const person = personFromAadhaar(result.body.aadhaar)
  await finish()
  // We have what we need, so access to their DigiLocker is given up straight away.
  await setuRequest('digilocker', 'GET', `${path}/revoke`).catch(() => {})
  return { state: 'DONE', person }
}
