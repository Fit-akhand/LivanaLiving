import jwt from 'jsonwebtoken'

const DAY_MS = 24 * 60 * 60 * 1000

// Two tokens. The access token opens the pages and lasts a few minutes. The refresh token, kept by the
// browser for the length of the sign-in, is swapped for a new access token when that runs out.
export const ACCESS_MS = 15 * 60 * 1000
export const REFRESH_GRACE_MS = 30 * 1000

// A sign-in lasts while it is used: it ends after two days with no use, and every renewal starts the two
// days again. Someone who opens the app daily stays signed in; after two quiet days the password is asked.
export const SESSION_IDLE_MS = 2 * DAY_MS

export const sessionFor = () => ({ days: 2, ms: SESSION_IDLE_MS })

export const generateAccessToken = (
  user,
  expiresIn = ACCESS_MS / 1000
) => {
  return jwt.sign(
    {
      // Marks an access token. Longer-lived tokens from before this change are refused.
      typ: 'access',
      userId: user._id.toString(),
      role: user.role,
      organizationId: user.organization?.toString() || null,
      // Raised when the password is reset or the account is switched off, which ends every older session.
      tv: user.tokenVersion || 0,
    },
    process.env.JWT_SECRET,
    {
      expiresIn,
    }
  )
}
