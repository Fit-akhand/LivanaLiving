// Creates the maintenance login, or sets a new password for it and switches it on again.
import bcrypt from 'bcryptjs'
import Organization from '../models/Organization.js'
import User from '../models/User.js'

export const saveSupportAccount = async ({ name, email, phone, password }) => {
  const owners = await User.find({ role: 'BUSINESS_OWNER', isSupport: { $ne: true }, isDemo: { $ne: true }, organization: { $ne: null } }).select('organization')
  if (!owners.length) throw new Error('There is no business yet. Run "npm run setup:livana" first.')
  if (owners.length > 1) throw new Error('This database has more than one business. The maintenance login needs exactly one.')
  const organization = await Organization.findById(owners[0].organization).select('_id')

  const existing = await User.findOne({ email })
  if (existing && !existing.isSupport) throw new Error('That e-mail already belongs to another account. Use a different one.')
  if (await User.exists({ phone, _id: { $ne: existing?._id } })) throw new Error('That mobile number already belongs to another account. Use a different one.')

  const passwordHash = await bcrypt.hash(password, 12)
  if (existing) {
    Object.assign(existing, { name, phone, passwordHash, status: 'ACTIVE', tokenVersion: existing.tokenVersion + 1 })
    await existing.save()
    return { created: false }
  }
  await User.create({ name, email, phone, passwordHash, role: 'BUSINESS_OWNER', isSupport: true, organization: organization._id, status: 'ACTIVE', isPhoneVerified: true, isEmailVerified: true })
  return { created: true }
}
