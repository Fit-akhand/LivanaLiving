// Creates the owner, the business, and its properties, rooms and beds. No residents, prices or payment
// details are created. Safe to run again: what was set up once is never created a second time, and nothing
// the owner changed or deleted in the app is touched.
import bcrypt from 'bcryptjs'
import mongoose from 'mongoose'
import Bed from '../models/Bed.js'
import Organization from '../models/Organization.js'
import Property from '../models/Property.js'
import Room from '../models/Room.js'
import User from '../models/User.js'
import { BRAND } from '../constants/brand.js'

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]'])

// The script is for this computer only, and only for a Livana database.
export const assertLocalDatabase = (uri) => {
  const match = /^mongodb:\/\/(?:[^@/]*@)?([^/?]+)\/([^?]*)/.exec(String(uri || ''))
  if (!match) throw new Error('Refusing to run: set MONGODB_URI to a local "mongodb://…/livana_…" address.')
  const hosts = match[1].split(',').map((h) => h.replace(/:\d+$/, '').toLowerCase())
  if (!hosts.every((h) => LOCAL_HOSTS.has(h))) throw new Error('Refusing to run: the database is not on this computer.')
  if (!match[2].startsWith('livana_')) throw new Error('Refusing to run: the database name must start with "livana_".')
}

export const checkOwner = ({ name, phone, email, password }, { needPassword = true } = {}) => {
  const problems = []
  if (!name || name.trim().length < 2) problems.push('OWNER_NAME (at least 2 letters)')
  if (!/^[6-9]\d{9}$/.test(phone || '')) problems.push('OWNER_PHONE (10 digit mobile number)')
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email || '')) problems.push('OWNER_EMAIL')
  if (needPassword && String(password || '').length < 10) problems.push('OWNER_PASSWORD (at least 10 characters)')
  return problems
}

export const setupLivana = async ({ owner, properties, sharing }) => {
  // Collections and their indexes must exist before the transaction starts.
  await Promise.all([User, Organization, Property, Room, Bed].map((model) => model.init()))
  const email = owner.email.trim().toLowerCase()
  const result = { ownerCreated: false, properties: 0, rooms: 0, beds: 0, skipped: [] }

  const session = await mongoose.startSession()
  try {
    // Everything or nothing.
    await session.withTransaction(async () => {
      Object.assign(result, { ownerCreated: false, properties: 0, rooms: 0, beds: 0, skipped: [] })
      let user = await User.findOne({ role: 'BUSINESS_OWNER', isDemo: { $ne: true }, isSupport: { $ne: true } }).session(session)
      if (user && user.email !== email) throw new Error('An owner already exists with a different e-mail. Run again with that e-mail.')
      let organization = user?.organization ? await Organization.findById(user.organization).session(session) : null

      if (!user) {
        const problems = checkOwner(owner)
        if (problems.length) throw new Error(`Give these first: ${problems.join(', ')}.`)
        const userId = new mongoose.Types.ObjectId()
        ;[user] = await User.create([{
          _id: userId, name: owner.name.trim(), phone: owner.phone, email, role: 'BUSINESS_OWNER', status: 'ACTIVE',
          passwordHash: await bcrypt.hash(owner.password, 12), isPhoneVerified: true, isEmailVerified: true,
        }], { session })
        result.ownerCreated = true
      }
      if (!organization) {
        ;[organization] = await Organization.create([{ name: BRAND.name, legalName: BRAND.company, owner: user._id, phone: user.phone, email: user.email }], { session })
        await User.updateOne({ _id: user._id }, { $set: { organization: organization._id } }, { session })
      }

      const done = new Set(organization.setupKeys || [])
      for (const { key, rooms, ...details } of properties) {
        // Already set up once, or added by hand under the same name: leave it exactly as it is.
        const byName = await Property.exists({ organization: organization._id, name: details.name }).session(session)
        if (done.has(key) || byName) {
          result.skipped.push(details.name)
          done.add(key)
          continue
        }
        const [property] = await Property.create([{ ...details, organization: organization._id }], { session })
        result.properties += 1
        for (const { floor, roomNumber } of rooms) {
          const [room] = await Room.create([{
            organization: organization._id, property: property._id, roomNumber, floor,
            type: sharing.type, capacity: sharing.beds.length,
          }], { session })
          await Bed.insertMany(sharing.beds.map((bedNumber) => ({ organization: organization._id, property: property._id, room: room._id, bedNumber })), { session })
          result.rooms += 1
          result.beds += sharing.beds.length
        }
        done.add(key)
      }
      await Organization.updateOne({ _id: organization._id }, { $set: { setupKeys: [...done] } }, { session })
    })
  } finally {
    await session.endSession()
  }
  return result
}
