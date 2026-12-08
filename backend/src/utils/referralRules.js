// Pure rules for referral rewards.

export const referralState = (enquiry) => {
  const referral = enquiry?.referral
  if (!referral) return null
  if (!referral.reward) return 'NO_REWARD'
  if (referral.applied >= referral.reward) return 'GIVEN'
  // A reward is earned when the referred person actually moves in.
  if (enquiry.status === 'CONVERTED') return 'DUE'
  return enquiry.status === 'LOST' ? 'LOST' : 'WAITING'
}

// How a reward comes off the referrer's unpaid rent, oldest month first. Money already recorded and
// waiting to be verified is not reduced, so a due can never drop below what has been handed over.
export const planCredit = (amount, dues, pendingByDue = new Map()) => {
  let left = amount
  const plan = []
  for (const due of [...dues].sort((a, b) => new Date(a.dueDate) - new Date(b.dueDate))) {
    const open = due.amount - due.paidAmount - (pendingByDue.get(String(due._id)) || 0)
    const take = Math.min(left, open)
    if (take <= 0) continue
    plan.push({ due, amount: take })
    left -= take
    if (!left) break
  }
  return plan
}
