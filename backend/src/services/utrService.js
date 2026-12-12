// Everything recorded under one transaction number, to compare with the bank statement.
import Advance from '../models/Advance.js'
import Deposit from '../models/Deposit.js'
import Payment from '../models/Payment.js'
import { PERMISSIONS } from '../constants/permissions.js'
import { accessiblePropertyIds, createError } from './access.js'

export const utrSummary = async ({ user, reference }) => {
  const value = reference?.trim()
  if (!value) throw createError('Type the transaction number.', 400)
  const property = { $in: await accessiblePropertyIds(user, PERMISSIONS.VIEW_PAYMENTS) }
  const where = { organization: user.organization, property }
  const [payments, advances, deposits] = await Promise.all([
    // Rent paid out of an advance is left out: the advance itself is counted.
    Payment.find({ ...where, transactionReference: value, status: { $in: ['PENDING', 'VERIFIED'] }, advance: null }).populate('tenant', 'name').populate('rentDue', 'billingMonth').lean(),
    Advance.find({ ...where, reference: value, status: 'ACTIVE' }).populate('tenant', 'name').lean(),
    Deposit.find({ ...where, 'receipts.reference': value }).populate('tenant', 'name').lean(),
  ])
  const parts = [
    ...payments.map((p) => ({ kind: 'RENT', tenantName: p.tenant?.name, billingMonth: p.rentDue?.billingMonth || null, amount: p.amount, date: p.paymentDate, status: p.status })),
    ...advances.map((a) => ({ kind: 'ADVANCE', tenantName: a.tenant?.name, billingMonth: null, amount: a.amount, date: a.receivedOn, status: 'VERIFIED' })),
    ...deposits.flatMap((d) => d.receipts.filter((r) => r.reference === value).map((r) => ({ kind: 'SECURITY', tenantName: d.tenant?.name, billingMonth: null, amount: r.amount, date: r.receivedOn, status: 'VERIFIED' }))),
  ]
  return { reference: value, total: Math.round(parts.reduce((s, p) => s + p.amount, 0) * 100) / 100, parts }
}
