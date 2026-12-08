// The state of a rent bill from what is owed and paid. Pure.
export const dueStatusFor = ({ amount, paidAmount, dueDate }, now = new Date()) => {
  if (paidAmount >= amount) return 'PAID'
  if (paidAmount > 0) return 'PARTIAL'
  return new Date(dueDate) < now ? 'OVERDUE' : 'PENDING'
}

// A month typed as YYYY-MM: the month must be 01 to 12.
export const MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/
