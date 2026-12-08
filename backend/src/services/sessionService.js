import crypto from 'node:crypto'

import RefreshSession from '../models/RefreshSession.js'
import User from '../models/User.js'
import { generateAccessToken, REFRESH_GRACE_MS, SESSION_IDLE_MS } from '../utils/token.js'

const fingerprint = (token) => crypto.createHash('sha256').update(String(token)).digest('hex')

const issue = async ({ user, family, expiresAt, tokenVersion }) => {
  const token = crypto.randomBytes(32).toString('base64url')
  await RefreshSession.create({ user, family, expiresAt, tokenVersion, tokenHash: fingerprint(token) })
  return { token, expiresAt }
}

// Called at sign-in. `ms` is how long the person stays signed in.
export const startSession = async (userId, ms) => {
  const user = await User.findById(userId).select('tokenVersion')
  return issue({ user: user._id, family: crypto.randomUUID(), expiresAt: new Date(Date.now() + ms), tokenVersion: user.tokenVersion || 0 })
}

const ended = () => Object.assign(new Error('Your session has ended. Please sign in again.'), { statusCode: 401 })

const closeFamily = (family) => RefreshSession.deleteMany({ family })

// Swaps a refresh token for a new access token and, normally, a new refresh token.
export const renewSession = async (token) => {
  if (!token) throw ended()
  const tokenHash = fingerprint(token)
  const found = await RefreshSession.findOne({ tokenHash })
  if (!found || found.expiresAt <= new Date()) throw ended()

  const user = await User.findById(found.user)
  if (!user || user.status !== 'ACTIVE' || (user.tokenVersion || 0) !== found.tokenVersion) {
    await closeFamily(found.family)
    throw ended()
  }

  // Taken in one step, so only one request can rotate a token.
  const taken = await RefreshSession.findOneAndUpdate({ _id: found._id, usedAt: null }, { $set: { usedAt: new Date() } }, { returnDocument: 'after' })
  if (taken) {
    // Each use starts the two quiet days again, so the sign-in slides forward while it is in use.
    const refresh = await issue({ user: user._id, family: found.family, expiresAt: new Date(Date.now() + SESSION_IDLE_MS), tokenVersion: found.tokenVersion })
    return { accessToken: generateAccessToken(user), refresh }
  }

  const used = await RefreshSession.findById(found._id).select('usedAt')
  if (!used) throw ended()
  // Two tabs renewing at the same moment send the same token. Shortly after its use it still gives an access
  // token (the browser already has the new refresh token). Later than that, someone is replaying an old
  // token, so the whole sign-in is closed.
  if (Date.now() - used.usedAt.getTime() <= REFRESH_GRACE_MS) return { accessToken: generateAccessToken(user), refresh: null }
  await closeFamily(found.family)
  throw ended()
}

// Sign out: the token and every token it replaced or was replaced by stop working.
export const endSession = async (token) => {
  if (!token) return
  const found = await RefreshSession.findOne({ tokenHash: fingerprint(token) }).select('family')
  if (found) await closeFamily(found.family)
}
