// Saves money all together or not at all, and only once for one form.
import crypto from 'node:crypto'
import mongoose from 'mongoose'

import SavedRequest from '../models/SavedRequest.js'

const fail = (message, statusCode) => Object.assign(new Error(message), { statusCode })

export const OTHER_PAYMENT_MESSAGE = 'A different payment was already saved from this form. Reload the page and check it.'

// The Idempotency-Key header: the form sends the same one on every try. Older pages send none.
export const saveKeyOf = (req) => {
  const key = req.get('idempotency-key')
  if (key === undefined) return null
  if (!/^[A-Za-z0-9_-]{8,80}$/.test(key)) throw fail('The form key is not right. Reload the page and try again.', 400)
  return key
}

const plain = (value) => JSON.parse(JSON.stringify(value ?? null))

// Runs `work(session)` in one database transaction. With a key, the second try gets the first answer back
// (`repeated` is true, so nothing is announced again). `work` may run more than once when two saves meet,
// so it must read what it changes inside the session and must not send messages.
export const saveOnce = async ({ user, key = null, action, payload = null, work }) => {
  const fingerprint = crypto.createHash('sha256').update(JSON.stringify([String(user._id), action, plain(payload)])).digest('hex')

  const earlier = async () => {
    const row = key && (await SavedRequest.findOne({ organization: user.organization, key }).lean())
    if (!row) return null
    if (row.fingerprint !== fingerprint) throw fail(OTHER_PAYMENT_MESSAGE, 409)
    return { result: row.result, repeated: true }
  }

  const before = await earlier()
  if (before) return before

  const session = await mongoose.startSession()
  try {
    let result
    await session.withTransaction(async () => {
      const [row] = key ? await SavedRequest.create([{ organization: user.organization, key, fingerprint }], { session }) : []
      result = await work(session)
      if (row) await SavedRequest.updateOne({ _id: row._id }, { $set: { result: plain(result) } }, { session })
    })
    return { result, repeated: false }
  } catch (error) {
    // The other press won: give back what it saved.
    if (error?.code === 11000 && error.keyPattern?.key) {
      const saved = await earlier()
      if (saved) return saved
    }
    throw error
  } finally {
    await session.endSession()
  }
}
