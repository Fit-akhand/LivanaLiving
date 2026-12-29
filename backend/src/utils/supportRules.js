// The maintenance (support) login: what whoever looks after the app may and may not do with it.
//
// In the owner view it can look at everything and make ordinary changes. It can never change where money
// goes or what people pay, confirm or record money, manage who has access, or permanently delete.
// While viewing as a manager, staff member or resident it can only look.

const SAFE = new Set(['GET', 'HEAD', 'OPTIONS'])

const PROTECTED = [
  [/^\/api\/payment-settings\b/, 'change payment details'],
  [/^\/api\/pricing\b/, 'change prices or rent'],
  [/^\/api\/listings\b/, 'change public pages or the reservation amount'],
  [/^\/api\/payments\b/, 'record, approve or reject payments'],
  [/^\/api\/deposits\b/, 'record deposits'],
  [/^\/api\/advances\b/, 'record or return advance money'],
  [/^\/api\/onboarding\/[^/]+\/deposit-payments/, 'record deposits'],
  [/^\/api\/reservations\b/, 'approve or reject reservations'],
  [/^\/api\/bookings\/[^/]+\/(receipts|move-in)/, 'record money for a booking'],
  [/^\/api\/enquiries\/[^/]+\/referral\//, 'give referral rewards'],
  [/^\/api\/employees\b/, 'change employees, their pay or their documents'],
  [/^\/api\/(accounts|account-questions|accountants)\b/, 'check accounts, answer questions or change accountants'],
  [/^\/api\/(cash|end-of-day)\b/, 'record cash or close a day'],
  [/^\/api\/(payroll|gateway)\b/, 'pay salaries or take payments'],
  [/^\/api\/(managers|staff)\b/, 'add or change managers and staff'],
  [/^\/api\/account-deletions\b/, 'answer account deletion requests'],
  [/^\/api\/support\/access\b/, 'change maintenance access'],
  [/^\/api\/auth\/(me|organization)\b/, 'change profile or sign-in details'],
  [/^\/api\/documents\/[^/]+\/(countersign|sign-in-person|cancel)/, 'sign or cancel agreements'],
  [/^\/api\/tenants\/[^/]+\/agreement(\/renew)?\/?$/, 'make agreements'],
  [/^\/api\/tenants\/[^/]+\/extension\b/, 'answer extension requests'],
  [/^\/api\/document-templates\b/, 'change the agreement wording'],
  [/^\/api\/tenants\/[^/]+\/(invite|link)\b/, 'give residents a sign-in or a private link'],
  [/^\/api\/(rent|finance-settings)\b/, 'change rent, dues or rent rules'],
  [/^\/api\/expenses\b/, 'record or change expenses'],
  [/^\/api\/import\b/, 'add residents from a sheet'],
  [/^\/api\/room-lists\/[^/]+\/out\b/, 'charge for damage'],
]

// Always allowed: leaving, and choosing whose screens to look at.
const ALWAYS = [/^\/api\/auth\/logout\b/, /^\/api\/support\/view\b/]

const pathOf = (url) => String(url || '').split('?')[0].replace(/\/{2,}/g, '/').toLowerCase()

// Returns why a request is refused, or null when it may go ahead.
export const supportRefusal = ({ method, url, body, viewing }) => {
  if (SAFE.has(method)) return null
  const path = pathOf(url)
  if (ALWAYS.some((rule) => rule.test(path))) return null
  if (viewing) return 'You are only looking at this person’s screens. Go back to the admin view to make changes.'
  if (method === 'DELETE') return 'The maintenance login cannot delete records. Ask the owner.'
  const found = PROTECTED.find(([rule]) => rule.test(path))
  if (found) return `The maintenance login cannot ${found[1]}. Ask the owner.`
  // A booking made with a token is money recorded.
  if (/^\/api\/bookings\/?$/.test(path) && body?.receipt) return 'The maintenance login cannot record money for a booking. Ask the owner.'
  return null
}
