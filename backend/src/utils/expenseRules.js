// Pure rules for an expense: which money is online, whose money it was, and when a bill is missing.
export const ONLINE_METHODS = ['UPI', 'BANK_TRANSFER', 'CARD']
export const isOnline = (method) => ONLINE_METHODS.includes(method)

export const BILL_FROM = 500 // rupees
export const MAX_BILLS = 5

// "user:<id>", "employee:<id>", "online", or "none" when nobody was written down.
export const payerKey = (paidBy) => {
  if (!paidBy?.kind) return 'none'
  if (paidBy.kind === 'ONLINE') return 'online'
  return paidBy.user ? `user:${paidBy.user._id || paidBy.user}` : `employee:${paidBy.employee?._id || paidBy.employee}`
}

export const currentBills = (expense) => (expense.bills || []).filter((bill) => !bill.removedAt)

// A bill is asked for from ₹500. Salaries have none.
export const billMissing = (expense) =>
  expense.status !== 'VOIDED' && expense.category !== 'SALARY' && expense.amount >= BILL_FROM && !currentBills(expense).length && !expense.receiptUrl

// What the screens get on top of the stored entry.
export const showExpense = (expense) => ({
  ...expense,
  bills: currentBills(expense).map(({ _id, mimeType, addedByName, addedAt }) => ({ _id, mimeType, addedByName, addedAt })),
  // The accountant's check is shown on the accounts pages only.
  check: undefined,
  payerKey: payerKey(expense.paidBy),
  noBill: billMissing(expense),
})
