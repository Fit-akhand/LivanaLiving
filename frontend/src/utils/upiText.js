// Picks the amount and the 12 digit UPI reference (UTR) out of the text read from a payment screenshot.
// Reading photos is never certain, so each value says whether it was found next to a clear label.

const number = (text) => Math.round(Number(String(text).replace(/,/g, '')))
const plausible = (n) => Number.isFinite(n) && n >= 1 && n <= 10_000_000

// Twelve digits, possibly in groups ("4331 1234 5678"), not part of a longer number or code.
const TWELVE = String.raw`(?<![A-Za-z0-9+])((?:\d[ \t]?){11}\d)(?![ \t]?\d)`
const LABELS = [
  String.raw`UTR`,
  String.raw`UPI[ \t]*(?:transaction|txn|trans)[ \t]*(?:id|no)`,
  String.raw`UPI[ \t]*Ref(?:erence)?\.?[ \t]*(?:no|number|id)?`,
  String.raw`(?:bank[ \t]*)?Ref(?:erence)?\.?[ \t]*(?:no|number|id)`,
  String.raw`RRN`,
]

const findUtr = (text) => {
  for (const label of LABELS) {
    const match = text.match(new RegExp(`${label}[^0-9]{0,25}${TWELVE}`, 'i'))
    if (match) return { utr: match[1].replace(/\D/g, ''), utrSure: true }
  }
  // Without a label, accept a 12 digit number only if there is exactly one and it is not a phone number.
  const found = new Set(
    [...text.matchAll(new RegExp(TWELVE, 'g'))].map((m) => m[1].replace(/\D/g, '')).filter((n) => !/^91[6-9]\d{9}$/.test(n))
  )
  return found.size === 1 ? { utr: [...found][0], utrSure: false } : { utr: null, utrSure: false }
}

const MONEY = String.raw`(\d{1,3}(?:,\d{2,3})+|\d{1,8})(?:\.\d{1,2})?`

const findAmount = (text, expected) => {
  const marked = [...text.matchAll(new RegExp(`(?:₹|\\bRs\\.?|\\bINR)[ \\t]*${MONEY}`, 'gi'))].map((m) => number(m[1])).filter(plausible)
  if (marked.length) return { amount: marked.includes(expected) ? expected : marked[0], amountSure: true }

  const labelled = text.match(new RegExp(`(?:amount|you paid|paid amount|total)[ \\t]*[:\\-]?[ \\t]*[^0-9A-Za-z\\n]{0,3}${MONEY}`, 'i'))
  if (labelled && plausible(number(labelled[1]))) return { amount: number(labelled[1]), amountSure: true }

  // A line holding only a number, perhaps after a symbol the reader mistook for the rupee sign.
  const alone = text
    .split('\n')
    .map((line) => line.trim().match(new RegExp(`^[^0-9A-Za-z]{0,2}[ \\t]*(?:[%zZ?F¥€£][ \\t]*)?${MONEY}$`)))
    .filter(Boolean)
    .map((m) => number(m[1]))
    .filter((n) => plausible(n) && !(n >= 2000 && n <= 2099 && n !== expected))
  if (expected) {
    if (alone.includes(expected)) return { amount: expected, amountSure: false }
    // The rupee sign is sometimes read as an extra leading digit.
    if (alone.some((n) => String(n).slice(1) === String(expected))) return { amount: expected, amountSure: false }
  }
  return { amount: alone[0] ?? null, amountSure: false }
}

export const parseUpiText = (raw, { expected = 0 } = {}) => {
  const text = String(raw || '').replace(/\r/g, '')
  return {
    ...findUtr(text),
    ...findAmount(text, expected),
    looksUnpaid: /\b(failed|failure|declined|pending|processing|not successful|request(ed)? money)\b/i.test(text),
  }
}
