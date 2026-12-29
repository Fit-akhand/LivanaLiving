import jwt from 'jsonwebtoken'
import User from '../models/User.js'
import { logSupport, viewedUser } from '../services/supportService.js'
import { supportRefusal } from '../utils/supportRules.js'
import { accountantRefused } from '../utils/accountantRules.js'
import { demoRefuses } from '../utils/demoRules.js'
import { MINUTE, byIp, rateLimit } from './rateLimit.js'

const demoWriteLimit = rateLimit({ name: 'demo-write-ip', windowMs: 15 * MINUTE, max: 150, key: byIp })

export const protect = async (req, res, next) => {
  try {
    const token = req.cookies.livana_token

    if (!token) {
      return res.status(401).json({
        success: false,
        message: 'Authentication required.',
      })
    }

    const decoded = jwt.verify(
      token,
      process.env.JWT_SECRET
    )

    if (decoded.typ !== 'access') {
      return res.status(401).json({
        success: false,
        message: 'Your session has ended. Please sign in again.',
      })
    }

    const user = await User.findById(decoded.userId)

    if (!user) {
      return res.status(401).json({
        success: false,
        message: 'User no longer exists.',
      })
    }

    // A password reset (or a switched-off account) ends sessions that started before it.
    if ((decoded.tv || 0) !== (user.tokenVersion || 0)) {
      return res.status(401).json({
        success: false,
        message: 'Your session has ended. Please sign in again.',
      })
    }

    if (user.status !== 'ACTIVE') {
      return res.status(403).json({
        success: false,
        message: 'Your account is not active.',
      })
    }

    // The admin has one page and no business data. An accountant has the accounts pages only.
    const adminRefused = user.role === 'PLATFORM_ADMIN' && !/^\/api\/(admin(\/|$)|auth\/me\/?$)/i.test(req.originalUrl.split('?')[0])
    if (adminRefused || (user.role === 'ACCOUNTANT' && accountantRefused(req.originalUrl))) {
      return res.status(403).json({
        success: false,
        message: 'You do not have permission to perform this action.',
      })
    }

    // Demo guests may play with made-up data, within limits.
    if (
      user.isDemo &&
      !['GET', 'HEAD', 'OPTIONS'].includes(req.method) &&
      !req.originalUrl.startsWith('/api/auth/logout')
    ) {
      if (demoRefuses(req.originalUrl, req.headers['content-type'])) {
        return res.status(403).json({
          success: false,
          message: 'This is switched off in the demo. Sign in with your own account to use it.',
        })
      }
      req.user = user
      return demoWriteLimit(req, res, next)
    }

    req.user = user

    if (user.isSupport) {
      const viewed = req.cookies.livana_view ? await viewedUser(user, req.cookies.livana_view) : null
      if (viewed) {
        // The screens, and the limits, of the person being looked at.
        req.support = user
        req.user = viewed
      }
      const refusal = supportRefusal({ method: req.method, url: req.originalUrl, body: req.body, viewing: Boolean(viewed) })
      const changes = !['GET', 'HEAD', 'OPTIONS'].includes(req.method)
      const what = `${req.method} ${req.originalUrl.split('?')[0]}`
      if (refusal) {
        await logSupport(user, 'REFUSED', what)
        return res.status(403).json({ success: false, message: refusal })
      }
      if (changes && !req.originalUrl.startsWith('/api/support/view') && !req.originalUrl.startsWith('/api/auth/logout')) {
        res.on('finish', () => { if (res.statusCode < 400) logSupport(user, 'CHANGE', what) })
      }
    }

    next()
  } catch (error) {
    // Only a bad or old token means "sign in again". If the database does not answer, the person stays signed in.
    if (!(error instanceof jwt.JsonWebTokenError)) return next(error)
    return res.status(401).json({
      success: false,
      message: 'Invalid or expired authentication.',
    })
  }
}