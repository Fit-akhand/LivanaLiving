import { ACCESS_MS } from './token.js'

export const ACCESS_COOKIE = 'livana_token'
export const REFRESH_COOKIE = 'livana_refresh'

// Neither cookie can be read by page scripts. The refresh token is sent only to the sign-in routes.
const options = (path) => ({
  httpOnly: true,
  secure: process.env.NODE_ENV === 'production',
  sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'lax',
  path,
})

export const setAuthCookies = (res, { accessToken, refresh }) => {
  res.cookie(ACCESS_COOKIE, accessToken, { ...options('/'), maxAge: ACCESS_MS })
  if (refresh) res.cookie(REFRESH_COOKIE, refresh.token, { ...options('/api/auth'), maxAge: Math.max(0, refresh.expiresAt.getTime() - Date.now()) })
}

// Whose screens the maintenance login is looking at.
export const VIEW_COOKIE = 'livana_view'
export const setViewCookie = (res, token, maxAge) => res.cookie(VIEW_COOKIE, token, { ...options('/'), maxAge })
export const clearViewCookie = (res) => res.clearCookie(VIEW_COOKIE, options('/'))

export const clearAuthCookies = (res) => {
  clearViewCookie(res)
  res.clearCookie(ACCESS_COOKIE, options('/'))
  res.clearCookie(REFRESH_COOKIE, options('/api/auth'))
}
