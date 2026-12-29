// Nothing dated in a sent or closed month may be added, changed or removed. It sits on the money models
// themselves, so every page, job and import goes through it, also those added later.
import { currentMonth } from '../utils/moneyDates.js'
import { afterUpdate, changedFacts, FACTS } from '../utils/moneyFacts.js'
import MonthClose, { LOCKED } from './MonthClose.js'

const words = (month) => new Date(`${month}-15T00:00:00Z`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' })
export const lockedMessage = (month) => `The accounts of ${words(month)} are sent or closed, so nothing with a date in that month can be added, changed or removed. Use a later date, or ask the owner to open the month again.`

// The first of these { property, day } whose month is locked, or null. A running month is never locked.
export const lockedMonthOf = async (places, session = null) => {
  const pairs = new Map()
  for (const { property, day } of places) {
    const month = String(day || '').slice(0, 7)
    if (property && month && month < currentMonth()) pairs.set(`${property}|${month}`, { property, month })
  }
  if (!pairs.size) return null
  const found = await MonthClose.findOne({ $or: [...pairs.values()], status: { $in: LOCKED } }).select('month').session(session).lean()
  return found?.month || null
}
export const assertMonthOpen = async (places, { message = lockedMessage, session = null } = {}) => {
  const month = await lockedMonthOf([places].flat(), session)
  if (month) throw Object.assign(new Error(message(month)), { statusCode: 409 })
}

export const lockMonths = (schema, name) => {
  const facts = FACTS[name]
  const check = (before, after, session) => assertMonthOpen(changedFacts(before, after), { session })

  schema.pre('save', async function () {
    const session = this.$session()
    const old = this.isNew ? null : await this.constructor.collection.findOne({ _id: this._id }, session ? { session } : {})
    await check(old ? facts(old) : [], facts(this.toObject()), session)
  })
  schema.pre('insertMany', async function (docs, options) {
    await check([], [docs].flat().flatMap((d) => facts(d.toObject?.() || d)), options?.session || null)
  })
  const session = (query) => query.getOptions().session || null
  const stored = (query) => query.model.find(query.getFilter()).setOptions({ session: session(query) }).lean()
  schema.pre(['updateOne', 'updateMany', 'findOneAndUpdate'], { query: true, document: false }, async function () {
    const docs = await stored(this)
    await check(docs.flatMap(facts), docs.flatMap((d) => facts(afterUpdate(d, this.getUpdate()))), session(this))
  })
  schema.pre(['deleteOne', 'deleteMany', 'findOneAndDelete'], { query: true, document: false }, async function () {
    await check((await stored(this)).flatMap(facts), [], session(this))
  })
  // Writes that cannot be looked at first.
  schema.pre(['replaceOne', 'findOneAndReplace'], { query: true, document: false }, function () { throw new Error('Money records are not replaced.') })
  schema.pre('bulkWrite', function () { throw new Error('Money records are not written in bulk.') })
}
