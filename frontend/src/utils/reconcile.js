// Matches payments tenants submitted (waiting for verification) against the credits on a bank statement.
//
//  MATCH     the payment's UTR is on the statement and the amount is the same.
//  MISMATCH  the UTR is on the statement but the amount is different. Needs a human look.
//  NOT_FOUND the UTR is not on the statement (not credited yet, wrong UTR, or wrong statement period).
//
// Statement credits that match no waiting payment come back too. splitRecorded then sets aside the ones the app
// has already recorded; what is left is money in that nobody has claimed yet.

const digits = (value) => String(value ?? '').replace(/\D/g, '')

export const matchPayments = ({ credits, payments }) => {
  const used = new Set()

  const results = payments.map((payment) => {
    const utr = digits(payment.transactionReference)
    const index = utr.length >= 6
      ? credits.findIndex((c, i) => !used.has(i) && digits(`${c.narration} ${c.ref}`).includes(utr))
      : -1

    if (index < 0) return { payment, status: 'NOT_FOUND', credit: null }

    used.add(index)
    const credit = credits[index]
    return { payment, status: Math.abs(credit.amount - payment.amount) < 0.5 ? 'MATCH' : 'MISMATCH', credit }
  })

  return { results, unclaimed: credits.filter((_, i) => !used.has(i)) }
}

// The numbers written on a statement line, each taken whole. Banks pad them with leading zeros.
const numbersIn = (text) => (String(text).match(/\d+/g) || []).map((n) => n.replace(/^0+/, ''))

// Stricter than matching above: a recorded number must equal a whole number on the line, so that a short
// reference typed by hand can never hide unrelated money.
export const splitRecorded = (credits, references) => {
  const known = new Set(references.map((r) => digits(r).replace(/^0+/, '')).filter((r) => r.length >= 6))
  const recorded = []
  const unclaimed = []
  for (const credit of credits) {
    const found = numbersIn(`${credit.narration} ${credit.ref}`).some((n) => known.has(n))
    ;(found ? recorded : unclaimed).push(credit)
  }
  return { recorded, unclaimed }
}

// Finds statement lines by name, number, date or amount ("9500" and "9,500" both work).
export const searchCredits = (credits, query) => {
  const wanted = String(query).trim().toLowerCase()
  if (!wanted) return credits
  const amount = wanted.replace(/[,₹\s]/g, '')
  return credits.filter((c) => `${c.narration} ${c.ref} ${c.date}`.toLowerCase().includes(wanted) || (amount !== '' && String(c.amount).includes(amount)))
}
