import jwt from 'jsonwebtoken'
import User from '../models/User.js'
import { logSupport, viewedUser } from '../services/supportService.js'
import { supportRefusal } from '../utils/supportRules.js'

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

    // Shared demo guests may look around but never change data.
    if (
      user.isDemo &&
      !['GET', 'HEAD', 'OPTIONS'].includes(req.method) &&
      !req.originalUrl.startsWith('/api/auth/logout')
    ) {
      return res.status(403).json({
        success: false,
        message:
          'This is a read-only demo. Sign in with your own account to make changes.',
      })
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
    return res.status(401).json({
      success: false,
      message: 'Invalid or expired authentication.',
    })
  }
}