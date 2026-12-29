// What new expenses can be for. Older records may carry an old kind; those still show and can be filtered.
export const EXPENSE_CATEGORIES = ['ELECTRICITY', 'WIFI', 'VEGETABLES', 'MILK', 'GAS', 'GROCERY', 'MAINTENANCE', 'SALARY', 'CLEANING', 'OTHER']
export const LEGACY_EXPENSE_CATEGORIES = ['WATER', 'INTERNET', 'FOOD', 'SUPPLIES', 'TAX', 'MARKETING']
export const ALL_EXPENSE_CATEGORIES = [...EXPENSE_CATEGORIES, ...LEGACY_EXPENSE_CATEGORIES]
export const MONEY_METHODS = ['CASH', 'UPI', 'BANK_TRANSFER', 'CARD', 'OTHER']
export const ADVANCE_METHODS = ['CASH', 'UPI', 'BANK_TRANSFER', 'OTHER']

export const isOnline = (method) => ['UPI', 'BANK_TRANSFER', 'CARD'].includes(method)
export const payerName = (expense) => expense?.paidBy?.name || 'Not written'

export const words = (value) => {
  if (value === 'UPI') return 'UPI'
  if (value === 'WIFI') return 'Wi-Fi'
  return String(value || '').replaceAll('_', ' ').toLowerCase().replace(/^./, (c) => c.toUpperCase())
}

// "Other · Pooja items" for an Other expense, else the plain category.
export const categoryLabel = (expense) => (expense?.category === 'OTHER' && expense.otherType ? `Other · ${expense.otherType}` : words(expense?.category))

const ROLES = { BUSINESS_OWNER: 'Owner', LANDLORD: 'Owner', PROPERTY_MANAGER: 'Manager', STAFF: 'Staff' }
export const roleWord = (role) => ROLES[role] || ''

// "Sunil Yadav (Staff)"
export const person = (name, role) => `${name || '—'}${roleWord(role) ? ` (${roleWord(role)})` : ''}`
