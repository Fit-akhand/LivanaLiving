// Pure rules for adding up money: where it went, on what, and who handled it.
import { payerKey } from './expenseRules.js'
import { todayInIndia } from './passRules.js'

// Totals of `rows` grouped by `keyOf`, biggest first. `describe` gives the fields shown for a group.
export const groupTotals = (rows, keyOf, describe) => {
  const groups = new Map()
  for (const row of rows) {
    const key = keyOf(row)
    if (!groups.has(key)) groups.set(key, { ...describe(row), total: 0, count: 0 })
    const group = groups.get(key)
    group.total += row.amount
    group.count += 1
  }
  return [...groups.values()].sort((a, b) => b.total - a.total)
}

const written = (value) => String(value || '').trim().replace(/\s+/g, ' ')

export const breakdown = (expenses) => ({
  // Where: each property with what it was spent on.
  byProperty: groupTotals(expenses, (e) => String(e.property?._id || e.property), (e) => ({ _id: String(e.property?._id || e.property), name: e.property?.name || 'Property' }))
    .map((group) => ({
      ...group,
      categories: groupTotals(expenses.filter((e) => String(e.property?._id || e.property) === group._id), (e) => e.category, (e) => ({ category: e.category })),
    })),
  // Paid to: "Sharma Electricals" and "sharma  electricals" are one. Empty means nobody wrote it down.
  byPaidTo: groupTotals(expenses, (e) => written(e.paidTo).toLowerCase(), (e) => ({ name: written(e.paidTo) || null })),
  // Who: the person who added the entry.
  // Whose money: the owner, a manager, an employee, or the name for online payments.
  bySpender: groupTotals(expenses, (e) => payerKey(e.paidBy), (e) => ({ id: payerKey(e.paidBy), name: e.paidBy?.name || null, kind: e.paidBy?.kind || null })),
  byPerson: groupTotals(expenses, (e) => String(e.recordedBy?._id || e.recordedBy), (e) => ({ name: e.recordedBy?.name || 'Removed account', role: e.recordedBy?.role || null })),
})

const totalOf = (rows) => rows.reduce((sum, e) => sum + e.amount, 0)

// Rows put together by `keyOf`, each with its total, its count and its own rows, biggest first.
const split = (rows, keyOf) => {
  const groups = new Map()
  for (const row of rows) {
    const key = keyOf(row)
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(row)
  }
  return [...groups.entries()].map(([key, items]) => ({ key, total: totalOf(items), count: items.length, items })).sort((a, b) => b.total - a.total)
}

// By type, then who was paid, then each payment. An "Other" is its own type by what was written.
export const tree = (expenses) => ({
  total: totalOf(expenses),
  count: expenses.length,
  types: split(expenses, (e) => (e.category === 'OTHER' ? `OTHER:${written(e.otherType).toLowerCase()}` : e.category)).map(({ items, ...type }) => ({
    ...type,
    category: items[0].category,
    otherType: items[0].category === 'OTHER' ? written(items[0].otherType) || null : null,
    people: split(items, (e) => written(e.paidTo).toLowerCase()).map(({ items: payments, ...person }) => ({
      ...person,
      name: written(payments[0].paidTo) || null,
      payments: payments.map((e) => ({ _id: e._id, amount: e.amount, date: e.expenseDate, method: e.paymentMethod, description: e.description || null, property: e.property?.name || null })),
    })),
  })),
})

// How a field is compared and remembered: dates by calendar day, empty text as nothing.
const plain = (field, value) => {
  if (field === 'expenseDate') return value ? todayInIndia(new Date(value)) : null
  if (field === 'amount') return Number(value)
  return value === undefined || value === '' ? null : value
}

// What an edit really changes. `to` keeps the value to save; the history stores days as "YYYY-MM-DD".
export const expenseChanges = (current, wanted, fields) =>
  fields
    .filter((field) => wanted[field] !== undefined)
    .map((field) => ({ field, from: plain(field, current[field]), to: plain(field, wanted[field]) }))
    .filter((change) => change.from !== change.to)
