// Pure rules for rent paid early (a resident's advance).

export const ADVANCE_METHODS = ['CASH', 'UPI', 'BANK_TRANSFER', 'OTHER']

// Rent payments know only three ways of paying.
export const rentMethodFor = (method) => ({ CASH: 'CASH', UPI: 'UPI', BANK_TRANSFER: 'ONLINE', OTHER: 'CASH' })[method]

// What is still with us: received, minus used for rent, minus given back.
export const balanceOf = ({ amount, used = 0, returned = 0 }) => amount - used - returned

// Which advance pays which rent. Oldest rent first, from the oldest advance first. An advance never pays a month
// older than the one it was taken for. Rent already reported by the resident and waiting to be checked is left alone.
export const planAdvance = (advances, dues, pendingByDue = new Map()) => {
  const money = advances.map((advance) => ({ advance, left: balanceOf(advance) })).filter((m) => m.left > 0)
  const plan = []
  for (const due of [...dues].sort((a, b) => new Date(a.dueDate) - new Date(b.dueDate))) {
    let needed = due.amount - due.paidAmount - (pendingByDue.get(String(due._id)) || 0)
    for (const m of money) {
      if (needed <= 0) break
      if (m.advance.forMonth && due.billingMonth && due.billingMonth < m.advance.forMonth) continue
      const take = Math.min(m.left, needed)
      if (take <= 0) continue
      plan.push({ advance: m.advance, due, amount: take })
      m.left -= take
      needed -= take
    }
  }
  return plan
}
