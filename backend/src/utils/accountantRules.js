// What an accountant's sign-in may open. Everything that is not in this list is closed, also things added later.
const OPEN = [
  /^\/api\/accounts(\/|$)/,
  /^\/api\/account-questions(\/|$)/,
  /^\/api\/notifications(\/|$)/,
  /^\/api\/auth\/(me|logout)(\/|$)/,
]

export const accountantRefused = (url) => {
  const path = String(url || '').split('?')[0].toLowerCase()
  return !OPEN.some((rule) => rule.test(path))
}
