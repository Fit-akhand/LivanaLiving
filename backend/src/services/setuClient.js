// Calls to Setu (setu.co). Keys come from the server's environment and never reach the browser.
// Nothing sent or received here is written to the log: it is people's identity data.
import { createError } from './access.js'

const PRODUCT_ENV = { pan: 'SETU_PAN_PRODUCT_ID', digilocker: 'SETU_DIGILOCKER_PRODUCT_ID' }

const credentials = (product) => ({
  id: process.env.SETU_CLIENT_ID,
  secret: process.env.SETU_CLIENT_SECRET,
  product: process.env[PRODUCT_ENV[product]],
})

export const setuConfigured = (product) => Object.values(credentials(product)).every(Boolean)

export const setuBaseUrl = () => (process.env.SETU_BASE_URL || 'https://dg-sandbox.setu.co').replace(/\/+$/, '')

// Returns { status, body }. Throws only when Setu cannot be used at all.
export const setuRequest = async (product, method, path, body) => {
  if (!setuConfigured(product)) throw createError('This ID check is not switched on yet. Add the Setu keys on the server.', 503)
  const keys = credentials(product)

  let response
  try {
    response = await fetch(`${setuBaseUrl()}${path}`, {
      method,
      headers: {
        'x-client-id': keys.id,
        'x-client-secret': keys.secret,
        'x-product-instance-id': keys.product,
        ...(body ? { 'content-type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(20000),
    })
  } catch {
    throw createError('Setu could not be reached. Try again, or type the details by hand.', 502)
  }

  // 502, not 401: a 401 from here would sign the person out of the app.
  if (response.status === 401 && !/user_not_authenticated|token_revoked/.test(await response.clone().text())) {
    throw createError('Setu refused the keys. Check the Setu keys on the server.', 502)
  }
  if (response.status === 403) throw createError('Setu refused the keys. Check the Setu keys on the server.', 502)
  return { status: response.status, body: await response.json().catch(() => ({})) }
}
