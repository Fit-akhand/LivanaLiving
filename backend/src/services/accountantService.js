// Accountants: the owner adds them, chooses their properties, and can switch them off.
import bcrypt from 'bcryptjs'
import mongoose from 'mongoose'
import Accountant from '../models/Accountant.js'
import Organization from '../models/Organization.js'
import Property from '../models/Property.js'
import User from '../models/User.js'
import { generateInvitationToken, hashInvitationToken } from '../utils/invitationToken.js'
import { accessiblePropertyIds, createError, isOwner } from './access.js'
import { phoneForms } from './authService.js'
import { recordChange } from './changeLogService.js'
import { sendInvitationMessage } from './eventMessaging.js'

const LINK_MS = 3 * 24 * 60 * 60 * 1000

// The properties whose accounts this person may see: all of them for the owner, the chosen ones for an accountant.
export const accountsProperties = async (user) => {
  if (isOwner(user)) return accessiblePropertyIds(user)
  if (user.role !== 'ACCOUNTANT') throw createError('You do not have permission to perform this action.', 403)
  const record = await Accountant.findOne({ user: user._id, organization: user.organization }).select('properties').lean()
  const active = await Property.find({ _id: { $in: record?.properties || [] }, organization: user.organization, status: 'ACTIVE' }).select('_id').lean()
  return active.map((p) => p._id)
}

const checkedProperties = async (user, ids) => {
  const unique = [...new Set(ids.map(String))]
  const found = await Property.find({ _id: { $in: unique }, organization: user.organization, status: 'ACTIVE' }).select('name').lean()
  if (!unique.length || found.length !== unique.length) throw createError('Choose properties of your own organization.', 400)
  return found
}

const present = (record, account, names) => ({
  _id: record._id, name: account?.name || record.name, phone: account?.phone || record.phone, email: account?.email || record.email || null,
  properties: record.properties.map((id) => ({ _id: id, name: names.get(String(id)) || 'Closed property' })),
  // INVITED: has not chosen a password yet.
  state: !account ? 'INVITED' : account.status === 'ACTIVE' ? 'ACTIVE' : 'OFF',
  linkExpiresAt: record.linkHash ? record.linkExpiresAt : null,
  lastLoginAt: account?.lastLoginAt || null,
})

export const listAccountants = async (user) => {
  const { organization } = user
  const records = await Accountant.find({ organization }).sort({ createdAt: 1 }).lean()
  const [accounts, properties] = await Promise.all([
    User.find({ _id: { $in: records.map((r) => r.user).filter(Boolean) } }).select('name phone email status lastLoginAt').lean(),
    Property.find({ organization }).select('name').lean(),
  ])
  const names = new Map(properties.map((p) => [String(p._id), p.name]))
  return { accountants: records.map((r) => present(r, accounts.find((a) => String(a._id) === String(r.user)), names)) }
}

const find = async (user, id) => {
  const record = await Accountant.findOne({ _id: id, organization: user.organization })
  if (!record) throw createError('Accountant not found.', 404)
  return record
}

const sendLink = async (user, record, places) => {
  const { token, tokenHash } = generateInvitationToken()
  record.linkHash = tokenHash
  record.linkExpiresAt = new Date(Date.now() + LINK_MS)
  await record.save()
  const link = `${process.env.FRONTEND_URL || 'http://localhost:5183'}/accountant/activate/${token}`
  await sendInvitationMessage({
    organization: user.organization, propertyName: places.map((p) => p.name).join(', '), inviterName: user.name,
    name: record.name, role: 'an accountant', link, phone: record.phone, email: record.email,
  })
  return { invitationLink: link, expiresAt: record.linkExpiresAt, accountant: { _id: record._id, name: record.name, phone: record.phone }, properties: places.map((p) => p.name) }
}

export const addAccountant = async ({ user, name, phone, email = null, propertyIds }) => {
  const places = await checkedProperties(user, propertyIds)
  const same = phoneForms(phone)
  if (await User.exists({ $or: [{ phone: { $in: same } }, ...(email ? [{ email }] : [])] })) throw createError('This mobile number or e-mail already has an account.', 409)
  if (await Accountant.exists({ organization: user.organization, phone: { $in: same }, user: null })) throw createError('This number is already invited. Send a new link instead.', 409)
  const record = new Accountant({ organization: user.organization, name, phone, email, properties: places.map((p) => p._id), addedBy: user._id })
  const answer = await sendLink(user, record, places)
  await recordChange({ user, area: 'ACCESS', subject: name, action: `Added an accountant for ${places.length === 1 ? places[0].name : `${places.length} properties`}.` })
  return answer
}

// The old link stops working. For someone who has joined already, the link lets them choose a new password.
export const newAccountantLink = async ({ user, id }) => {
  const record = await find(user, id)
  const account = record.user ? await User.findById(record.user).select('name phone email status').lean() : null
  if (account && account.status !== 'ACTIVE') throw createError('This accountant is switched off. Switch the sign-in on first.', 409)
  if (account) Object.assign(record, { name: account.name, phone: account.phone, email: account.email || null })
  const places = await Property.find({ _id: { $in: record.properties } }).select('name').lean()
  return sendLink(user, record, places)
}

export const setAccountantProperties = async ({ user, id, propertyIds }) => {
  const record = await find(user, id)
  const places = await checkedProperties(user, propertyIds)
  record.properties = places.map((p) => p._id)
  await record.save()
  await recordChange({ user, area: 'ACCESS', subject: record.name, action: `Changed the accountant’s properties to: ${places.map((p) => p.name).join(', ')}.`.slice(0, 200) })
  return listAccountants(user)
}

// Switching off ends every sign-in at once and makes a waiting link useless.
export const switchAccountant = async ({ user, id, on }) => {
  const record = await find(user, id)
  if (!record.user) throw createError('This invitation was not used yet. Remove it instead.', 409)
  await User.updateOne({ _id: record.user, role: 'ACCOUNTANT' }, { $set: { status: on ? 'ACTIVE' : 'SUSPENDED' }, $inc: { tokenVersion: 1 } })
  if (!on) await Accountant.updateOne({ _id: record._id }, { $set: { linkHash: null, linkExpiresAt: null } })
  await recordChange({ user, area: 'ACCESS', subject: record.name, action: `Switched the accountant’s sign-in ${on ? 'on' : 'off'}.` })
  return listAccountants(user)
}

// Only an invitation nobody used can be removed.
export const removeAccountant = async ({ user, id }) => {
  const removed = await Accountant.findOneAndDelete({ _id: id, organization: user.organization, user: null })
  if (!removed) {
    await find(user, id)
    throw createError('This accountant has joined, so the record stays. Switch the sign-in off instead.', 409)
  }
  await recordChange({ user, area: 'ACCESS', subject: removed.name, action: 'Removed an accountant’s unused invitation.' })
  return listAccountants(user)
}

/* ------------------------------------------------------------- the private link (signed out) */

const gone = () => createError('This link has been used or has run out. Ask the owner for a new one.', 410)
const waiting = (token) => ({ linkHash: hashInvitationToken(String(token)), linkExpiresAt: { $gt: new Date() } })

export const openInvitation = async (token) => {
  const record = await Accountant.findOne(waiting(token)).select('name organization user').lean()
  if (!record) throw gone()
  const organization = await Organization.findById(record.organization).select('name').lean()
  return { name: record.name, organization: organization?.name || null, again: Boolean(record.user) }
}

export const activateAccountant = async ({ token, password }) => {
  const passwordHash = await bcrypt.hash(password, 12)
  try {
    await mongoose.connection.transaction(async (session) => {
      // The link is taken in one step, so it works once even when opened twice at the same moment.
      const record = await Accountant.findOneAndUpdate(waiting(token), { $set: { linkHash: null, linkExpiresAt: null } }, { session, returnDocument: 'after' })
      if (!record) throw gone()
      if (record.user) {
        const done = await User.updateOne({ _id: record.user, role: 'ACCOUNTANT', status: 'ACTIVE' }, { $set: { passwordHash }, $inc: { tokenVersion: 1 } }, { session })
        if (!done.matchedCount) throw gone()
        return
      }
      const [account] = await User.create([{
        name: record.name, phone: record.phone, email: record.email, organization: record.organization, role: 'ACCOUNTANT', status: 'ACTIVE', passwordHash,
      }], { session })
      await Accountant.updateOne({ _id: record._id }, { $set: { user: account._id } }, { session })
    })
  } catch (error) {
    if (error.code === 11000) throw createError('This mobile number or e-mail already has an account. Ask the owner.', 409)
    throw error
  }
  return { ready: true }
}
