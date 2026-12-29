// The admin's switch for the whole app. It is read from the database on every request, so a click works at
// once on every server. It never changes by itself.
import AppControl from '../models/AppControl.js'
import { createError } from './access.js'

const ON = { mode: 'ON', bookings: true, onlinePayments: true }

export const appState = async () => {
  const saved = await AppControl.findById('app').select('mode bookings onlinePayments').lean()
  return saved ? { mode: saved.mode, bookings: saved.bookings, onlinePayments: saved.onlinePayments } : ON
}

export const controlPage = async () => {
  const saved = await AppControl.findById('app').lean()
  return { ...ON, ...(saved && { mode: saved.mode, bookings: saved.bookings, onlinePayments: saved.onlinePayments }), history: [...(saved?.history || [])].reverse().slice(0, 100) }
}

// One change at a time. Limiting something needs a reason; switching it on again does not.
export const changeControl = async ({ user, what, to, reason = null }) => {
  const limits = what === 'mode' ? to !== 'ON' : to === false
  if (limits && !reason) throw createError('Write the reason.', 400)
  await AppControl.updateOne({ _id: 'app' }, { $setOnInsert: ON }, { upsert: true }).catch((e) => { if (e.code !== 11000) throw e })
  const before = await AppControl.findOneAndUpdate(
    { _id: 'app', [what]: { $ne: to } },
    [{ $set: { [what]: { $literal: to }, history: { $concatArrays: ['$history', [{ what, from: `$${what}`, to: { $literal: to }, reason: { $literal: reason }, byName: { $literal: user.name }, at: '$$NOW' }]] } } }],
    { updatePipeline: true }
  )
  return { changed: Boolean(before), ...(await controlPage()) }
}
