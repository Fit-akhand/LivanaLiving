import mongoose from 'mongoose'

import Problem from '../models/Problem.js'
import { cleanMessage, cleanPath, problemCode } from '../utils/problemRules.js'
import { createError, isOwner } from './access.js'

const SAVE_WITHIN_MS = 1500

// Gives a failure its code and keeps a cleaned line about it. Never fails itself, and never makes the person
// wait long: on Vercel nothing runs after the answer is sent, so it is saved first.
export const recordProblem = async (req, error) => {
  const code = problemCode()
  const cause = error.cause || error
  const row = {
    code,
    organization: req.user?.organization || null,
    role: req.user?.role || null,
    method: req.method,
    path: cleanPath(req.originalUrl),
    message: cleanMessage(cause.message),
  }
  console.error(`[problem ${code}] ${row.method} ${row.path} (${row.role || 'not signed in'}): ${row.message}`)
  if (process.env.NODE_ENV !== 'production' && cause.stack) console.error(cause.stack)

  if (mongoose.connection.readyState === 1) {
    let timer
    await Promise.race([
      Problem.create(row).catch((e) => console.error('[problem] could not save:', cleanMessage(e.message))),
      new Promise((resolve) => { timer = setTimeout(resolve, SAVE_WITHIN_MS) }),
    ])
    clearTimeout(timer)
  }
  return code
}

// The owner's list: their own organisation, and failures where nobody was signed in.
export const listProblems = async ({ user }) => {
  if (!isOwner(user)) throw createError('Only the owner can see the problems.', 403)
  const problems = await Problem.find({ organization: { $in: [user.organization, null] } }).sort({ createdAt: -1 }).limit(200).select('-organization').lean()
  return { problems }
}
