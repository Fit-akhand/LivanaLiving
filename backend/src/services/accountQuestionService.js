// Questions the accountant asks, and their answers.
import AccountQuestion from '../models/AccountQuestion.js'
import BankLine from '../models/BankLine.js'
import Expense from '../models/Expense.js'
import Organization from '../models/Organization.js'
import PropertyManagerAssignment from '../models/PropertyManagerAssignment.js'
import User from '../models/User.js'
import { todayInIndia } from '../utils/passRules.js'
import { createError, isOwner } from './access.js'
import { accountsProperties } from './accountantService.js'
import { questionsScope } from './accountsService.js'
import { createNotifications } from './notificationService.js'

const rupees = (n) => `₹${Number(n).toLocaleString('en-IN')}`
const dmy = (day) => `${day.slice(8, 10)}/${day.slice(5, 7)}/${day.slice(0, 4)}`
const word = (value) => String(value || '').replaceAll('_', ' ').toLowerCase().replace(/^./, (c) => c.toUpperCase())

const tell = (user, to, title, question) => {
  if (String(to._id) === String(user._id)) return null
  const link = to.role === 'ACCOUNTANT' ? '/accounts/questions' : '/account-questions'
  return createNotifications({ recipients: [to._id], organization: user.organization, type: 'GENERAL', title, message: `${user.name}, about ${question.subject}: ${question.messages.at(-1).text}`.slice(0, 480), data: { link } })
    .catch((e) => console.error('[questions] notice failed:', e.message))
}

const show = (q, user) => {
  const { _id, about, expense, bankLine, manager, subject, to, toName, askedByName, status, messages, settledByName, settledAt, createdAt, updatedAt, property } = q
  return {
    _id, about, expense, bankLine, manager, subject, to, toName, askedByName, status, settledByName, settledAt, createdAt, updatedAt, property,
    messages: messages.map(({ byName, text, at, by }) => ({ byName, text, at, mine: String(by) === String(user._id) })),
    mayAnswer: status !== 'SETTLED' && (isOwner(user) || String(to) === String(user._id)),
    mayAskMore: status === 'ANSWERED' && user.role === 'ACCOUNTANT',
    maySettle: status !== 'SETTLED' && (isOwner(user) || user.role === 'ACCOUNTANT'),
  }
}

export const listQuestions = async ({ user, status }) => {
  const scope = await questionsScope(user)
  const open = { WAITING: 0, ANSWERED: 1, SETTLED: 2 }
  const rows = await AccountQuestion.find({ ...scope, ...(status ? { status } : {}) }).populate('property', 'name').sort({ updatedAt: -1 }).limit(200).lean()
  return { questions: rows.sort((a, b) => open[a.status] - open[b.status]).map((q) => show(q, user)) }
}

// Who a question goes to: the person it is about when they can still sign in, else the owner.
const receiver = async (organization, personId) => {
  const person = personId ? await User.findOne({ _id: personId, organization, status: 'ACTIVE', role: { $in: ['BUSINESS_OWNER', 'LANDLORD', 'PROPERTY_MANAGER', 'STAFF'] }, isSupport: { $ne: true } }).select('name role').lean() : null
  if (person) return person
  const org = await Organization.findById(organization).select('owner').lean()
  const owner = await User.findById(org?.owner).select('name role').lean()
  if (!owner) throw createError('There is nobody to ask.', 409)
  return owner
}

// `person`: ask whoever entered it (or the manager) and not the owner.
export const askQuestion = async ({ user, about, expenseId = null, managerId = null, bankLineId = null, propertyId = null, person = false, text }) => {
  if (user.role !== 'ACCOUNTANT') throw createError('Only the accountant can ask here.', 403)
  const mine = (await accountsProperties(user)).map(String)
  const question = { organization: user.organization, about, askedBy: user._id, askedByName: user.name || null }
  let to = null
  if (about === 'EXPENSE') {
    const expense = expenseId ? await Expense.findOne({ _id: expenseId, organization: user.organization, property: { $in: mine } }).select('amount category otherType expenseDate property recordedBy').lean() : null
    if (!expense) throw createError('Expense not found.', 404)
    Object.assign(question, { expense: expense._id, property: expense.property, subject: `${expense.otherType || word(expense.category)} ${rupees(expense.amount)} of ${dmy(todayInIndia(new Date(expense.expenseDate)))}` })
    to = expense.recordedBy
  } else if (about === 'BANK_LINE') {
    const line = bankLineId ? await BankLine.findOne({ _id: bankLineId, organization: user.organization }).select('day amount out').lean() : null
    if (!line) throw createError('Bank line not found.', 404)
    Object.assign(question, { bankLine: line._id, subject: `Bank line ${rupees(line.amount)} ${line.out ? 'out' : 'in'}, ${dmy(line.day)}` })
  } else {
    if (propertyId && !mine.includes(String(propertyId))) throw createError('You cannot see the accounts of this property.', 403)
    question.property = propertyId
    if (managerId) {
      if (!(await PropertyManagerAssignment.exists({ manager: managerId, property: { $in: mine } }))) throw createError('Manager not found.', 404)
      question.manager = managerId
      to = managerId
    }
    if (about === 'CASH' && !managerId) throw createError('Choose the manager.', 400)
    const manager = managerId ? await User.findById(managerId).select('name').lean() : null
    question.subject = about === 'CASH' ? `Cash with ${manager?.name || 'a manager'}` : 'Something else'
  }
  const receiverUser = await receiver(user.organization, person ? to : null)
  const saved = await AccountQuestion.create({ ...question, to: receiverUser._id, toName: receiverUser.name, messages: [{ by: user._id, byName: user.name, text }] })
  await tell(user, receiverUser, 'A question about the accounts', saved)
  return { question: show(saved.toObject(), user) }
}

const load = async (user, id) => {
  const question = await AccountQuestion.findOne({ $and: [{ _id: id }, await questionsScope(user)] })
  if (!question) throw createError('Question not found.', 404)
  return question
}

// The person asked (or the owner) answers; the accountant may ask again after an answer.
export const writeMessage = async ({ user, id, text }) => {
  const question = await load(user, id)
  if (question.status === 'SETTLED') throw createError('This question is settled.', 409)
  const asking = user.role === 'ACCOUNTANT'
  const updated = await AccountQuestion.findOneAndUpdate(
    { _id: id, status: { $ne: 'SETTLED' } },
    { $push: { messages: { by: user._id, byName: user.name, text, at: new Date() } }, $set: { status: asking ? 'WAITING' : 'ANSWERED' } },
    { returnDocument: 'after' }
  ).lean()
  if (!updated) throw createError('This question is settled.', 409)
  const other = await User.findById(asking ? question.to : question.askedBy).select('role').lean()
  if (other) await tell(user, other, asking ? 'A question about the accounts' : 'Your question was answered', updated)
  return { question: show(updated, user) }
}

export const settleQuestion = async ({ user, id }) => {
  if (!isOwner(user) && user.role !== 'ACCOUNTANT') throw createError('The accountant or the owner settles a question.', 403)
  await load(user, id)
  const updated = await AccountQuestion.findOneAndUpdate({ _id: id, status: { $ne: 'SETTLED' } }, { $set: { status: 'SETTLED', settledByName: user.name || null, settledAt: new Date() } }, { returnDocument: 'after' }).lean()
  if (!updated) throw createError('This question is already settled.', 409)
  return { question: show(updated, user) }
}
