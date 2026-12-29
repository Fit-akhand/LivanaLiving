import express from 'express'
import { z } from 'zod'
import { protect } from '../middlewares/authMiddleware.js'
import { MINUTE, rateLimit } from '../middlewares/rateLimit.js'
import { authorizeRoles } from '../middlewares/roleMiddleware.js'
import { validate, validateParams, validateQuery } from '../middlewares/validateMiddleware.js'
import { activateAccountant, addAccountant, listAccountants, newAccountantLink, openInvitation, removeAccountant, setAccountantProperties, switchAccountant } from '../services/accountantService.js'
import { askQuestion, listQuestions, settleQuestion, writeMessage } from '../services/accountQuestionService.js'
import { accountsHome, accountsSetup, billForCheck, cashForCheck, checkExpenses, countCash, EXPENSE_FILTERS, listForCheck, uncheckExpense } from '../services/accountsService.js'
import { addBankAccount, changeBankAccount, chooseEntries, choicesFor, clearLine, explainLine, LINE_FILTERS, listBankAccounts, listLines, missingFromBank, removeStatement, saveStatement } from '../services/bankService.js'
import { approveMonth, getMonth, listMonths, monthWorkbook, openMonth, sendBackMonth, sendMonth, takeBackMonth } from '../services/monthService.js'
import { saveKeyOf } from '../services/saveOnce.js'
import { EXPLAIN_REASONS } from '../utils/statementRules.js'
import { sendKycFile } from '../services/kycStorage.js'
import { MONTH_PATTERN } from '../utils/dueState.js'
import { handle, idParam, objectId, phoneField } from '../utils/http.js'

const month = z.string().regex(MONTH_PATTERN, 'Choose a month.').optional()
const scope = { month, propertyId: objectId.optional() }
const text = (max) => z.string().trim().max(max).transform((v) => v || null).nullable().optional()

// The accountant's own pages. The owner sees the same.
export const accountsRouter = express.Router()
accountsRouter.use(protect, authorizeRoles('ACCOUNTANT', 'BUSINESS_OWNER', 'LANDLORD'))
accountsRouter.get('/setup', handle((req) => accountsSetup(req.user)))
accountsRouter.get('/home', validateQuery(z.object(scope)), handle((req) => accountsHome({ user: req.user, ...req.validatedQuery })))
accountsRouter.get('/expenses', validateQuery(z.object({
  ...scope, filter: z.enum(EXPENSE_FILTERS).optional(), flag: z.enum(['CHANGED', 'TWICE', 'NO_BILL', 'NO_NUMBER', 'NO_PAYER']).optional(), page: z.coerce.number().int().min(1).max(500).optional(),
})), handle((req) => listForCheck({ user: req.user, ...req.validatedQuery })))
accountsRouter.post('/expenses/check', validate(z.object({ items: z.array(z.object({ id: objectId, mark: z.string().max(300) }).strict()).min(1).max(200) }).strict()), handle((req) => checkExpenses({ user: req.user, items: req.body.items })))
accountsRouter.post('/expenses/:id/uncheck', validateParams(idParam()), handle((req) => uncheckExpense({ user: req.user, id: req.params.id })))
accountsRouter.get('/expenses/:expenseId/bills/:billId', validateParams(z.object({ expenseId: objectId, billId: objectId })), handle(async (req, res) => { await sendKycFile(res, await billForCheck({ user: req.user, ...req.params })) }))
accountsRouter.get('/cash', validateQuery(z.object({ propertyId: objectId.optional() })), handle((req) => cashForCheck({ user: req.user, ...req.validatedQuery })))
accountsRouter.post('/cash/:managerId/count', validateParams(idParam('managerId')), validate(z.object({ counted: z.number().min(0).max(100_000_000), seen: z.number(), note: text(300) }).strict()),
  handle((req) => countCash({ user: req.user, managerId: req.params.managerId, ...req.body }), { status: 201, message: 'Count saved.' }))

// Bank statements. The file is read on the device: only day, amount, direction and transaction numbers come here.
const day = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/, 'Choose a day.')
const name = z.string().trim().min(2, 'Write a name.').max(60)
const line = validateParams(idParam())
const theMonth = z.string().regex(MONTH_PATTERN, 'Choose a month.')
accountsRouter.get('/bank/accounts', handle((req) => listBankAccounts(req.user)))
accountsRouter.post('/bank/accounts', validate(z.object({ name }).strict()), handle((req) => addBankAccount({ user: req.user, name: req.body.name }), { status: 201, message: 'Bank account added.' }))
accountsRouter.patch('/bank/accounts/:id', line, validate(z.object({ name: name.optional(), on: z.boolean().optional() }).strict()), handle((req) => changeBankAccount({ user: req.user, id: req.params.id, ...req.body })))
accountsRouter.post('/bank/statements', validate(z.object({
  accountId: objectId, from: day, to: day,
  lines: z.array(z.object({ day, amount: z.number().min(0.01).max(1_000_000_000), out: z.boolean(), refs: z.array(z.string().max(40).regex(/^[0-9A-Z]+$/)).max(4) }).strict()).max(1000, 'At most 1,000 lines at a time.'),
}).strict()), handle((req) => saveStatement({ user: req.user, key: saveKeyOf(req), ...req.body }), { status: 201 }))
accountsRouter.delete('/bank/statements/:id', line, handle((req) => removeStatement({ user: req.user, id: req.params.id })))
accountsRouter.get('/bank/lines', validateQuery(z.object({ month: theMonth, accountId: objectId.optional(), filter: z.enum(LINE_FILTERS).optional(), page: z.coerce.number().int().min(1).max(500).optional() })), handle((req) => listLines({ user: req.user, ...req.validatedQuery })))
accountsRouter.get('/bank/missing', validateQuery(z.object({ month: theMonth })), handle((req) => missingFromBank({ user: req.user, ...req.validatedQuery })))
accountsRouter.get('/bank/lines/:id/entries', line, handle((req) => choicesFor({ user: req.user, id: req.params.id })))
accountsRouter.put('/bank/lines/:id/entries', line, validate(z.object({ keys: z.array(z.string().regex(/^[a-z-]+:[a-f\d]{24}$/)).min(1, 'Choose at least one entry.').max(50) }).strict()), handle((req) => chooseEntries({ user: req.user, id: req.params.id, keys: req.body.keys })))
accountsRouter.put('/bank/lines/:id/reason', line, validate(z.object({ reason: z.enum(EXPLAIN_REASONS), note: text(300) }).strict()), handle((req) => explainLine({ user: req.user, id: req.params.id, ...req.body })))
accountsRouter.delete('/bank/lines/:id/answer', line, handle((req) => clearLine({ user: req.user, id: req.params.id })))

// Month end: the accountant sends, the owner approves.
const oneMonth = validateParams(z.object({ propertyId: objectId, month: theMonth }))
const why = validate(z.object({ note: z.string().trim().min(2, 'Write the reason.').max(500) }).strict())
const at = (req) => ({ user: req.user, ...req.params })
accountsRouter.get('/months/:propertyId', validateParams(z.object({ propertyId: objectId })), handle((req) => listMonths(at(req))))
accountsRouter.get('/months/:propertyId/:month', oneMonth, handle((req) => getMonth(at(req))))
accountsRouter.get('/months/:propertyId/:month/excel', oneMonth, handle(async (req, res) => {
  const { fileName, buffer } = await monthWorkbook(at(req))
  res.set({ 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': `attachment; filename="${fileName}"`, 'Cache-Control': 'private, no-store' })
  res.send(buffer)
}))
accountsRouter.post('/months/:propertyId/:month/send', oneMonth, handle((req) => sendMonth(at(req)), { message: 'Sent to the owner.' }))
accountsRouter.post('/months/:propertyId/:month/take-back', oneMonth, handle((req) => takeBackMonth(at(req))))
accountsRouter.post('/months/:propertyId/:month/approve', oneMonth, handle((req) => approveMonth(at(req))))
accountsRouter.post('/months/:propertyId/:month/send-back', oneMonth, why, handle((req) => sendBackMonth({ ...at(req), note: req.body.note })))
accountsRouter.post('/months/:propertyId/:month/open', oneMonth, why, handle((req) => openMonth({ ...at(req), note: req.body.note })))

// Questions: the accountant asks, managers, staff and the owner answer.
export const accountQuestionRouter = express.Router()
const words = z.string().trim().min(2, 'Write a few words.').max(1000)
accountQuestionRouter.use(protect, authorizeRoles('ACCOUNTANT', 'BUSINESS_OWNER', 'LANDLORD', 'PROPERTY_MANAGER', 'STAFF'))
accountQuestionRouter.get('/', validateQuery(z.object({ status: z.enum(['WAITING', 'ANSWERED', 'SETTLED']).optional() })), handle((req) => listQuestions({ user: req.user, ...req.validatedQuery })))
accountQuestionRouter.post('/', validate(z.object({
  about: z.enum(['EXPENSE', 'BANK_LINE', 'CASH', 'OTHER']), expenseId: objectId.optional(), bankLineId: objectId.optional(), managerId: objectId.optional(), propertyId: objectId.optional(), person: z.boolean().optional(), text: words,
}).strict()), handle((req) => askQuestion({ user: req.user, ...req.body }), { status: 201, message: 'Question sent.' }))
accountQuestionRouter.post('/:id/messages', validateParams(idParam()), validate(z.object({ text: words }).strict()), handle((req) => writeMessage({ user: req.user, id: req.params.id, text: req.body.text }), { status: 201 }))
accountQuestionRouter.post('/:id/settle', validateParams(idParam()), handle((req) => settleQuestion({ user: req.user, id: req.params.id })))

// The owner adds and switches off accountants.
export const accountantRouter = express.Router()
const propertyIds = z.array(objectId).min(1, 'Choose at least one property.').max(100)
const one = validateParams(idParam())

// The private link, opened without signing in.
const linkLimit = rateLimit({ name: 'accountant-link-ip', windowMs: 15 * MINUTE, max: 20 })
const token = validateParams(z.object({ token: z.string().regex(/^[a-f\d]{64}$/, 'This link is not valid.') }))
accountantRouter.get('/link/:token', linkLimit, token, handle((req) => openInvitation(req.params.token)))
accountantRouter.post('/link/:token', linkLimit, token, validate(z.object({ password: z.string().min(8, 'Password must be at least 8 characters').max(100) }).strict()), handle((req) => activateAccountant({ token: req.params.token, password: req.body.password }), { message: 'Your sign-in is ready.' }))

accountantRouter.use(protect, authorizeRoles('BUSINESS_OWNER'))
accountantRouter.get('/', handle((req) => listAccountants(req.user)))
accountantRouter.post('/', validate(z.object({
  name: z.string().trim().min(2, 'Enter the name.').max(100), phone: phoneField,
  email: z.preprocess((v) => (typeof v === 'string' && !v.trim() ? undefined : v), z.string().trim().toLowerCase().email('Enter a valid e-mail.').optional()), propertyIds,
}).strict()), handle((req) => addAccountant({ user: req.user, ...req.body }), { status: 201, message: 'Accountant added.' }))
accountantRouter.post('/:id/link', one, handle((req) => newAccountantLink({ user: req.user, id: req.params.id })))
accountantRouter.put('/:id/properties', one, validate(z.object({ propertyIds }).strict()), handle((req) => setAccountantProperties({ user: req.user, id: req.params.id, ...req.body }), { message: 'Properties saved.' }))
accountantRouter.patch('/:id/status', one, validate(z.object({ on: z.boolean() }).strict()), handle((req) => switchAccountant({ user: req.user, id: req.params.id, on: req.body.on })))
accountantRouter.delete('/:id', one, handle((req) => removeAccountant({ user: req.user, id: req.params.id }), { message: 'Invitation removed.' }))
