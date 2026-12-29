// Makes the admin sign-in that stands above the owner, or gives it a new password. There is only one.
import bcrypt from 'bcryptjs'
import User from '../models/User.js'

export const savePlatformAdmin = async ({ name, email, phone, password }) => {
  if (String(password || '').length < 10) throw new Error('The password needs 10 characters or more.')
  const existing = await User.findOne({ role: 'PLATFORM_ADMIN' })
  if (existing && existing.email !== email) throw new Error('There is already an admin with another e-mail. Use that e-mail to set a new password.')
  const taken = await User.findOne({ $or: [{ email }, { phone }], _id: { $ne: existing?._id } }).select('email').lean()
  if (taken) throw new Error(`That ${taken.email === email ? 'e-mail' : 'mobile number'} already belongs to another account. Use a different one.`)
  const passwordHash = await bcrypt.hash(password, 12)
  if (existing) {
    Object.assign(existing, { name, phone, passwordHash, status: 'ACTIVE', tokenVersion: (existing.tokenVersion || 0) + 1 })
    await existing.save()
    return { created: false }
  }
  await User.create({ name, email, phone, passwordHash, role: 'PLATFORM_ADMIN', organization: null, status: 'ACTIVE', isPhoneVerified: true, isEmailVerified: true })
  return { created: true }
}
