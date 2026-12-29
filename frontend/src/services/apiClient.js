import axios from 'axios'
import { API_URL } from '../config/api'
import { asArray } from '../utils/collections'

export { asArray }

export class ApiError extends Error {
  constructor({ message, status, errors, data }) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.errors = errors || []
    this.data = data
  }
}

export const apiClient = axios.create({
  baseURL: API_URL,
  withCredentials: true,
  timeout: 15000,
  headers: {
    'Content-Type': 'application/json',
  },
})

let onUnauthorized = null
let onAppState = null
// Told when a request is refused because the app is paused, on view only, or has something switched off.
export function setAppStateHandler(fn) {
  onAppState = fn
}

export function setUnauthorizedHandler(fn) {
  onUnauthorized = fn
}

// --------------------------------------------------
// STAYING SIGNED IN
// --------------------------------------------------
// The access token lasts 15 minutes. The browser also holds a refresh token, which the API swaps for a new
// access token. Both are cookies that this code cannot read.

const RENEW_EVERY_MS = 10 * 60 * 1000
// These answer for themselves: a 401 from them is not a reason to renew.
const SIGN_IN_ROUTES = ['/auth/login', '/auth/refresh', '/auth/logout', '/auth/demo', '/auth/setup-owner', '/auth/verify-setup', '/auth/forgot-password', '/auth/reset-password']

let renewing = null
let renewedAt = 0

// Everyone who asks while a renewal is running gets the same one.
export function renewSession() {
  renewing ||= apiClient
    .post('/auth/refresh')
    .then(() => { renewedAt = Date.now() })
    .finally(() => { renewing = null })
  return renewing
}

export const markSessionFresh = () => { renewedAt = Date.now() }

// Signing out waits for a renewal in flight, so that it cannot sign the person back in afterwards.
export const settleRenewal = () => Promise.resolve(renewing).catch(() => {})

const sessionOver = () => {
  if (typeof onUnauthorized === 'function') onUnauthorized()
}

// Renews ahead of time while someone is signed in. Photos and documents open as plain links, which cannot
// renew by themselves. Returns a function that stops it.
export function keepSessionFresh() {
  const check = () => {
    if (Date.now() - renewedAt < RENEW_EVERY_MS) return
    renewSession().catch((error) => { if (error.status === 401) sessionOver() })
  }
  check()
  const timer = window.setInterval(check, 60 * 1000)
  document.addEventListener('visibilitychange', check)
  window.addEventListener('focus', check)
  return () => {
    window.clearInterval(timer)
    document.removeEventListener('visibilitychange', check)
    window.removeEventListener('focus', check)
  }
}

apiClient.interceptors.response.use(
  (response) => response,
  async (error) => {
    const status = error.response?.status
    const payload = error.response?.data
    if (status === 503 && payload?.state) onAppState?.(payload.state)
    // No answer at all: a lost connection or a slow one.
    const message = error.response
      ? payload?.message || error.message || 'Unable to complete this request.'
      : 'No answer from the server. Check your internet and try again.'
    const errors = payload?.errors
    const failure = new ApiError({
      message,
      status,
      errors,
      data: payload,
    })

    const config = error.config
    const url = String(config?.url || '')
    if (status !== 401 || SIGN_IN_ROUTES.some((route) => url.includes(route))) return Promise.reject(failure)

    // The access token has probably run out: get a new one and send the same request once more.
    if (config && !config.renewed) {
      try {
        await renewSession()
      } catch (renewal) {
        // Only a clear "no" ends the session; a lost connection does not.
        if (renewal.status === 401) sessionOver()
        return Promise.reject(failure)
      }
      return apiClient({ ...config, renewed: true })
    }

    sessionOver()
    return Promise.reject(failure)
  }
)

export function unwrap(response) {
  return response.data
}

/**
 * Reconstruct pick keys when a caller accidentally spreads a string
 * (`...'properties'` → 'p','r','o',...). Real one-character keys are not used.
 */
export function normalizePickKeys(keys) {
  if (!keys?.length) return []
  if (keys.length === 1 && Array.isArray(keys[0])) {
    return keys[0].filter((key) => typeof key === 'string' && key.length)
  }
  if (keys.length > 2 && keys.every((key) => typeof key === 'string' && key.length === 1)) {
    return [keys.join('')]
  }
  return keys.filter((key) => typeof key === 'string' && key.length > 0)
}

export function pickData(payload, ...keys) {
  if (!payload) return null
  const resolved = normalizePickKeys(keys)
  const envelope = payload.data

  if (envelope != null && resolved.length) {
    if (typeof envelope === 'object' && !Array.isArray(envelope)) {
      for (const key of resolved) {
        if (envelope[key] !== undefined) return envelope[key]
      }
    }
  }

  for (const key of resolved) {
    if (payload[key] !== undefined) return payload[key]
  }

  if (!resolved.length) {
    return envelope !== undefined ? envelope : payload
  }

  return envelope !== undefined ? envelope : payload
}

export function pickList(payload, ...keys) {
  const resolved = normalizePickKeys(keys)
  return asArray(pickData(payload, ...resolved), ...resolved)
}

export function fieldErrors(error) {
  const map = {}
  const items = Array.isArray(error?.errors) ? error.errors : []
  for (const item of items) {
    if (item?.field) map[item.field] = item.message
  }
  return map
}
