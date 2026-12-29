// Stands in front of every address: view only lets nobody change anything, paused lets nobody in.
import { appState } from '../services/appControlService.js'

// Open in every state: signing in and out, the status, and the admin's own page (which has its own lock).
// The payment company's notice is let through as well, or money that a resident has already paid would be lost.
// The daily run looks at the state itself.
const OPEN = [
  ['POST', /^\/auth\/(login|logout|refresh)\/?$/], ['GET', /^\/auth\/me\/?$/], ['GET', /^\/app-status\/?$/],
  ['GET', /^\/admin(\/|$)/], ['POST', /^\/admin(\/|$)/], ['POST', /^\/gateway\/webhook\/?$/], ['GET', /^\/jobs\/daily\/?$/], ['POST', /^\/jobs\/daily\/?$/],
]
const READING = new Set(['GET', 'HEAD', 'OPTIONS'])

export const PAUSED = 'The service is paused.'
export const VIEW_ONLY = 'The app is on view only now. Nothing can be changed.'

export const refusalFor = ({ mode, method, path }) => {
  if (mode === 'ON' || OPEN.some(([m, rule]) => m === method && rule.test(path))) return null
  if (mode === 'PAUSED') return { state: 'PAUSED', message: PAUSED }
  return READING.has(method) ? null : { state: 'VIEW', message: VIEW_ONLY }
}

export const appControl = async (req, res, next) => {
  try {
    req.appState = await appState()
    const refusal = refusalFor({ mode: req.appState.mode, method: req.method, path: req.path })
    if (refusal) return res.status(503).set('Cache-Control', 'no-store').json({ success: false, ...refusal })
    next()
  } catch (error) { next(error) }
}

// For the routes that make a new booking, or begin an online payment.
export const onlyWhen = (what, message) => (req, res, next) =>
  (req.appState?.[what] === false ? res.status(503).json({ success: false, state: 'OFF', message }) : next())
export const bookingsOn = onlyWhen('bookings', 'New bookings are switched off for now.')
export const onlinePaymentsOn = onlyWhen('onlinePayments', 'Online payment is switched off for now. Please use UPI or cash.')
