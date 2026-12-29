// Pure rules for matching bank lines with the entries of the app.
import { addDays } from './passRules.js'

export const EXPLAIN_REASONS = ['CASH_PUT_IN', 'OWN_ACCOUNTS', 'OWNER_MONEY', 'MONEY_BACK', 'INTEREST', 'BANK_CHARGE', 'CASH_TAKEN', 'NOT_HOSTEL', 'OTHER']
export const LIKELY_DAYS = 5
export const CHOOSE_DAYS = 15
const SHORT = 10 // digits: a shorter number may be used again, so its day must be near
const SHORT_DAYS = 10

// A transaction number in one form: capitals, no spaces or signs, no zeros in front. Empty when it has fewer
// than 6 digits.
export const plainRef = (value) => {
  const ref = String(value || '').toUpperCase().replace(/[^0-9A-Z]/g, '').replace(/^0+/, '')
  return ref.replace(/\D/g, '').length >= 6 ? ref : ''
}
const near = (a, b, days) => a >= addDays(b, -days) && a <= addDays(b, days)
export const isNear = near
const round2 = (n) => Math.round(n * 100) / 100
const sum = (entries) => round2(entries.reduce((t, e) => t + e.amount, 0))
const same = (a, b) => Math.abs(a - b) < 0.005

// What an entry says now. When this changes, a choice made earlier falls away.
export const entryMark = (e) => [e.amount, e.day, e.out ? 'out' : 'in', e.method].join('|')

// lines: [{ _id, day, amount, out, refs, entries, explained }]; entries: online money of the app, as moneyMoves
// gives it. Returns a Map of line id -> { state, entries, likely, reopened } and the keys nobody claims.
export const matchLines = (lines, entries) => {
  const byKey = new Map(entries.map((e) => [e.key, e]))
  const claimed = new Map() // entry key -> line id
  const answers = new Map()
  const ordered = [...lines].sort((a, b) => a.day.localeCompare(b.day) || String(a._id).localeCompare(String(b._id)))

  // What a person decided comes first.
  for (const line of ordered) {
    const id = String(line._id)
    if (line.entries?.length) {
      const now = line.entries.map(({ key, mark }) => { const e = byKey.get(key); return e && entryMark(e) === mark ? e : null })
      if (now.every(Boolean)) {
        for (const e of now) claimed.set(e.key, id)
        answers.set(id, { state: 'MATCHED', entries: now, chosen: true })
      } else answers.set(id, { reopened: true })
    } else if (line.explained?.reason) answers.set(id, { state: 'EXPLAINED', entries: [] })
  }

  const byRef = new Map()
  for (const e of entries) {
    const ref = plainRef(e.ref)
    if (ref) byRef.set(ref, [...(byRef.get(ref) || []), e])
  }
  const open = ordered.filter((l) => !answers.get(String(l._id))?.state)
  const foundFor = (line) => {
    for (const ref of new Set((line.refs || []).map(plainRef).filter(Boolean))) {
      const found = (byRef.get(ref) || []).filter((e) => e.out === Boolean(line.out) && !claimed.has(e.key) && (ref.replace(/\D/g, '').length >= SHORT || near(e.day, line.day, SHORT_DAYS)))
      if (found.length) return found
    }
    return []
  }
  // Lines whose amount agrees first, so that a wrong amount never takes the entries of the right line.
  for (const exact of [true, false]) {
    for (const line of open) {
      const id = String(line._id)
      if (answers.get(id)?.state) continue
      const found = foundFor(line)
      if (!found.length || same(sum(found), line.amount) !== exact) continue
      for (const e of found) claimed.set(e.key, id)
      answers.set(id, { ...answers.get(id), state: exact ? 'MATCHED' : 'DIFFERENT', entries: found })
    }
  }
  for (const line of open) {
    const id = String(line._id)
    if (answers.get(id)?.state) continue
    answers.set(id, { ...answers.get(id), state: 'MISSING', entries: [], likely: entries.filter((e) => e.out === Boolean(line.out) && !claimed.has(e.key) && same(e.amount, line.amount) && near(e.day, line.day, LIKELY_DAYS)) })
  }
  return { answers, unclaimed: entries.filter((e) => !claimed.has(e.key)) }
}

// Is this day covered by one of the periods?
export const covers = (periods, day) => periods.some((p) => p.from <= day && p.to >= day)

// The key of each line: the same line read again gets the same key, two equal lines of one file get two.
export const lineKeys = (lines) => {
  const seen = new Map()
  return lines.map((l) => {
    const base = [l.day, l.out ? 'out' : 'in', l.amount.toFixed(2), [...(l.refs || [])].sort().join(',')].join('|')
    const n = seen.get(base) || 0
    seen.set(base, n + 1)
    return `${base}|${n}`
  })
}
