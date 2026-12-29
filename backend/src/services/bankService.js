// Bank accounts (by name), the days read from their statements, and what each bank line is in the app.
import AccountQuestion from '../models/AccountQuestion.js'
import BankAccount from '../models/BankAccount.js'
import BankLine from '../models/BankLine.js'
import BankStatement from '../models/BankStatement.js'
import Property from '../models/Property.js'
import { addDays, todayInIndia } from '../utils/passRules.js'
import { CHOOSE_DAYS, covers, entryMark, isNear, lineKeys, matchLines, plainRef } from '../utils/statementRules.js'
import { createError } from './access.js'
import { accountsProperties } from './accountantService.js'
import { recordChange } from './changeLogService.js'
import { lastDayOf } from './monthFigures.js'
import { moneyMoves, round2, sumOf, wayOf } from './moneyMoves.js'
import { saveOnce } from './saveOnce.js'

const PAGE = 100
const WINDOW = 92 // days around the shown lines in which entries and other lines are looked at
const ownerOnly = (user) => { if (user.role !== 'BUSINESS_OWNER') throw createError('Only the owner can change bank accounts.', 403) }

/* ---------------------------------------------------------- accounts */

export const listBankAccounts = async (user) => {
  const [accounts, statements] = await Promise.all([
    BankAccount.find({ organization: user.organization }).select('name on').sort({ createdAt: 1 }).lean(),
    BankStatement.find({ organization: user.organization }).select('account from to lines moneyIn moneyOut byName createdAt').sort({ from: -1, createdAt: -1 }).lean(),
  ])
  return { accounts: accounts.map((a) => ({ ...a, statements: statements.filter((s) => String(s.account) === String(a._id)) })) }
}
// A name, never the number: a long run of digits is refused.
const checkedName = async (user, name, except = null) => {
  if (/\d{5,}/.test(name.replace(/[\s-]/g, ''))) throw createError('Write a name such as “Main account”, not the account number.', 400)
  const same = await BankAccount.find({ organization: user.organization, _id: { $ne: except } }).select('name').lean()
  if (same.some((a) => a.name.toLowerCase() === name.toLowerCase())) throw createError('There is already an account with this name.', 409)
  return name
}
export const addBankAccount = async ({ user, name }) => {
  ownerOnly(user)
  const account = await BankAccount.create({ organization: user.organization, name: await checkedName(user, name) })
  await recordChange({ user, area: 'PAYMENT_DETAILS', action: `Bank account “${name}” added for reading statements.` })
  return { account: { _id: account._id, name: account.name, on: true } }
}
export const changeBankAccount = async ({ user, id, name, on }) => {
  ownerOnly(user)
  const account = await BankAccount.findOne({ _id: id, organization: user.organization })
  if (!account) throw createError('Bank account not found.', 404)
  if (name !== undefined) account.name = await checkedName(user, name, id)
  if (on !== undefined) account.on = on
  await account.save()
  return { account: { _id: account._id, name: account.name, on: account.on } }
}

/* --------------------------------------------------------- statements */

export const saveStatement = async ({ user, key = null, accountId, from, to, lines }) => {
  const account = await BankAccount.findOne({ _id: accountId, organization: user.organization, on: true }).lean()
  if (!account) throw createError('Choose a bank account.', 404)
  if (from > to || to > todayInIndia()) throw createError('Check the days of this statement.', 400)
  if (lines.some((l) => l.day < from || l.day > to)) throw createError('Some lines are outside the days of this statement.', 400)
  const rows = lines.map((l) => ({ day: l.day, amount: round2(l.amount), out: l.out, refs: [...new Set(l.refs.map(plainRef).filter(Boolean))] }))
  const keys = lineKeys(rows)

  const { result } = await saveOnce({
    user, key, action: 'BANK_STATEMENT', payload: { accountId, from, to, keys },
    work: async (session) => {
      const known = await BankLine.countDocuments({ account: accountId, key: { $in: keys } }).session(session)
      const again = await BankStatement.findOne({ account: accountId, from, to }).session(session).lean()
      if (again && known === rows.length) return { statement: again, added: 0, already: rows.length }
      const [statement] = await BankStatement.create([{
        organization: user.organization, account: accountId, from, to, lines: rows.length,
        moneyIn: sumOf(rows.filter((r) => !r.out)), moneyOut: sumOf(rows.filter((r) => r.out)), by: user._id, byName: user.name || null,
      }], { session })
      if (rows.length) {
        await BankLine.bulkWrite(rows.map((row, i) => ({
          updateOne: { filter: { account: account._id, key: keys[i] }, update: { $setOnInsert: { organization: user.organization, ...row, explained: null, answeredByName: null, answeredAt: null }, $addToSet: { statements: statement._id } }, upsert: true },
        })), { session })
      }
      return { statement: statement.toObject(), added: rows.length - known, already: known }
    },
  })
  return result
}

// The lines of this statement go, unless another statement has them too. Entries of the app stay.
export const removeStatement = async ({ user, id }) => {
  const { result } = await saveOnce({
    user, action: 'BANK_STATEMENT_REMOVED',
    work: async (session) => {
      const statement = await BankStatement.findOneAndDelete({ _id: id, organization: user.organization }).session(session)
      if (!statement) throw createError('Statement not found.', 404)
      await BankLine.updateMany({ statements: statement._id }, { $pull: { statements: statement._id } }, { session })
      const { deletedCount } = await BankLine.deleteMany({ account: statement.account, statements: { $size: 0 } }, { session })
      return { removed: deletedCount }
    },
  })
  return result
}

/* ----------------------------------------------------------- matching */

const monthOf = (month) => ({ from: `${month}-01`, to: lastDayOf(month) })

const matched = async ({ organization, from, to }) => {
  const [start, end] = [addDays(from, -WINDOW), addDays(to, WINDOW)]
  const [lines, moves] = await Promise.all([
    BankLine.find({ organization, day: { $gte: start, $lte: end } }).lean(),
    moneyMoves({ organization, from: start, to: end }),
  ])
  const entries = moves.filter((m) => wayOf(m.method) === 'ONLINE')
  return { lines, entries, ...matchLines(lines, entries) }
}

// Entries of a property this accountant does not have stay without a name.
const presenter = async (user) => {
  const mine = new Set((await accountsProperties(user)).map(String))
  const names = new Map((await Property.find({ organization: user.organization }).select('name').lean()).map((p) => [String(p._id), p.name]))
  const sees = (e) => mine.has(e.property)
  const show = (e) => (sees(e)
    ? { key: e.key, day: e.day, kind: e.kind, out: e.out, method: e.method, amount: e.amount, name: e.name, note: e.note, category: e.category || null, otherType: e.otherType || null, ref: e.ref, property: names.get(e.property) || null }
    : { key: null, day: e.day, out: e.out, amount: e.amount, hidden: true })
  return { sees, show }
}

const STATES = ['MISSING', 'DIFFERENT', 'EXPLAINED', 'MATCHED']
export const LINE_FILTERS = ['open', 'all', ...STATES]
const isOpen = (state) => state === 'MISSING' || state === 'DIFFERENT'

export const listLines = async ({ user, month, accountId, filter = 'open', page = 1 }) => {
  const { organization } = user
  const span = monthOf(month)
  const [{ lines, answers }, { show, sees }, accounts, asked] = await Promise.all([
    matched({ organization, ...span }), presenter(user), BankAccount.find({ organization }).select('name').lean(),
    AccountQuestion.aggregate([{ $match: { organization, about: 'BANK_LINE', status: { $ne: 'SETTLED' } } }, { $group: { _id: '$bankLine', n: { $sum: 1 } } }]),
  ])
  const names = new Map(accounts.map((a) => [String(a._id), a.name]))
  const questions = new Map(asked.map((q) => [String(q._id), q.n]))
  const mine = lines.filter((l) => l.day >= span.from && l.day <= span.to && (!accountId || String(l.account) === String(accountId)))
    .map((line) => ({ line, answer: answers.get(String(line._id)) })).sort((a, b) => a.line.day.localeCompare(b.line.day) || a.line.key.localeCompare(b.line.key))
  const keep = (state, name) => name === 'all' || (name === 'open' ? isOpen(state) : state === name)
  const wanted = mine.filter(({ answer }) => keep(answer.state, filter))
  return {
    total: wanted.length, page, more: wanted.length > page * PAGE,
    totals: {
      counts: Object.fromEntries(LINE_FILTERS.map((name) => [name, mine.filter(({ answer }) => keep(answer.state, name)).length])),
      in: sumOf(wanted.map((w) => w.line).filter((l) => !l.out)), out: sumOf(wanted.map((w) => w.line).filter((l) => l.out)),
    },
    rows: wanted.slice((page - 1) * PAGE, page * PAGE).map(({ line, answer }) => ({
      _id: line._id, key: `${line.account}|${line.key}`, day: line.day, amount: line.amount, out: line.out, refs: line.refs, account: names.get(String(line.account)) || null,
      state: answer.state, chosen: Boolean(answer.chosen), reopened: Boolean(answer.reopened),
      entries: answer.entries.map(show), entriesTotal: sumOf(answer.entries), likely: (answer.likely || []).filter(sees).map(show),
      explained: answer.state === 'EXPLAINED' ? line.explained : null, answeredBy: line.answeredByName, answeredAt: line.answeredAt, questions: questions.get(String(line._id)) || 0,
    })),
  }
}

// Online entries that are on no statement, only for days that every account in use has a statement for.
const notInBank = async ({ organization, month, unclaimed }) => {
  const { from, to } = monthOf(month)
  const accounts = await BankAccount.find({ organization, on: true }).select('name').lean()
  const periods = await BankStatement.find({ organization, account: { $in: accounts.map((a) => a._id) }, from: { $lte: to }, to: { $gte: from } }).select('account from to').lean()
  const known = (day) => accounts.length > 0 && accounts.every((a) => covers(periods.filter((p) => String(p.account) === String(a._id)), day))
  const days = []
  for (let day = from; day <= to; day = addDays(day, 1)) if (known(day)) days.push(day)
  const covered = new Set(days)
  const uncovered = accounts.filter((a) => { for (let day = from; day <= to; day = addDays(day, 1)) if (!covers(periods.filter((p) => String(p.account) === String(a._id)), day)) return true; return false })
  return { accounts: accounts.length, days: days.length, uncovered: uncovered.map((a) => a.name), entries: unclaimed.filter((e) => covered.has(e.day)) }
}
export const missingFromBank = async ({ user, month }) => {
  const [{ unclaimed }, { sees, show }] = await Promise.all([matched({ organization: user.organization, ...monthOf(month) }), presenter(user)])
  const found = await notInBank({ organization: user.organization, month, unclaimed })
  const rows = found.entries.filter(sees)
  return { accounts: found.accounts, days: found.days, uncovered: found.uncovered, total: sumOf(rows.filter((r) => !r.out)), totalOut: sumOf(rows.filter((r) => r.out)), rows: rows.map(show) }
}

// For the home page and the month end.
export const bankState = async ({ organization, month }) => {
  const span = monthOf(month)
  const { lines, answers, unclaimed } = await matched({ organization, ...span })
  const { accounts, uncovered } = await notInBank({ organization, month, unclaimed })
  return { accounts, uncovered, open: lines.filter((l) => l.day >= span.from && l.day <= span.to && isOpen(answers.get(String(l._id)).state)).length }
}

/* ------------------------------------------------- answering one line */

const lineOf = async (user, id) => {
  const line = await BankLine.findOne({ _id: id, organization: user.organization }).lean()
  if (!line) throw createError('Bank line not found.', 404)
  return line
}

// Entries that may be chosen for this line: same direction, within 15 days, not answering another line.
export const choicesFor = async ({ user, id }) => {
  const line = await lineOf(user, id)
  const [{ answers, unclaimed }, { sees, show }] = await Promise.all([matched({ organization: user.organization, from: line.day, to: line.day }), presenter(user)])
  const free = [...unclaimed, ...(answers.get(String(line._id))?.entries || [])]
  return { amount: line.amount, entries: free.filter((e) => e.out === line.out && sees(e) && isNear(e.day, line.day, CHOOSE_DAYS)).sort((a, b) => Math.abs(a.amount - line.amount) - Math.abs(b.amount - line.amount) || a.day.localeCompare(b.day)).map(show) }
}

const answer = async (user, line, change) => {
  await BankLine.updateOne({ _id: line._id }, change.entries
    ? { $set: { entries: change.entries, explained: null, answeredByName: user.name || null, answeredAt: new Date() } }
    : { $set: { explained: change.explained || null, answeredByName: change.explained ? user.name || null : null, answeredAt: change.explained ? new Date() : null }, $unset: { entries: 1 } })
}

export const chooseEntries = async ({ user, id, keys }) => {
  const line = await lineOf(user, id)
  const wanted = [...new Set(keys)]
  const [{ lines, answers, entries, unclaimed }, { sees }] = await Promise.all([matched({ organization: user.organization, from: line.day, to: line.day }), presenter(user)])
  const free = new Set([...unclaimed, ...(answers.get(String(line._id))?.entries || [])].map((e) => e.key))
  const chosen = wanted.map((key) => entries.find((e) => e.key === key))
  if (chosen.some((e) => !e || !sees(e))) throw createError('One of these entries was changed or removed. Look at the list again.', 409)
  if (chosen.some((e) => !free.has(e.key))) throw createError('One of these entries already answers another bank line.', 409)
  if (chosen.some((e) => e.out !== line.out || !isNear(e.day, line.day, CHOOSE_DAYS))) throw createError(`Choose entries within ${CHOOSE_DAYS} days of the bank line.`, 400)
  if (Math.abs(sumOf(chosen) - line.amount) >= 0.005) throw createError(`The entries add up to ₹${sumOf(chosen).toLocaleString('en-IN')}, but the bank line is ₹${line.amount.toLocaleString('en-IN')}.`, 400)
  // A choice that fell away on another line lets go of the entry.
  const stale = lines.filter((l) => answers.get(String(l._id))?.reopened && String(l._id) !== String(line._id) && l.entries.some((e) => wanted.includes(e.key)))
  for (const old of stale) await BankLine.updateOne({ _id: old._id }, { $unset: { entries: 1 } })
  try {
    await answer(user, line, { entries: chosen.map((e) => ({ key: e.key, mark: entryMark(e) })) })
  } catch (error) {
    if (error?.code === 11000) throw createError('One of these entries was just used for another bank line.', 409)
    throw error
  }
  return { state: 'MATCHED' }
}
export const explainLine = async ({ user, id, reason, note = null }) => {
  if (reason === 'OTHER' && !note) throw createError('Write a note.', 400)
  await answer(user, await lineOf(user, id), { explained: { reason, note } })
  return { state: 'EXPLAINED' }
}
export const clearLine = async ({ user, id }) => { await answer(user, await lineOf(user, id), {}); return { cleared: true } }
