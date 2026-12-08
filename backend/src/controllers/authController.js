import {
  setupBusinessOwner,
  verifyBusinessOwnerSetup,
  loginUser,
  demoLogin as demoLoginService,
  isDemoEnabled,
  DEMO_SESSION_MS,
  forgotPassword as forgotPasswordService,
  resetPassword as resetPasswordService,
} from '../services/authService.js'
import { endSession, renewSession, startSession } from '../services/sessionService.js'
import { clearAuthCookies, clearViewCookie, setAuthCookies } from '../utils/authCookies.js'
import { logSupport } from '../services/supportService.js'
import { findPhoto, photoInfo, removePhoto, savePhoto, updateMyProfile } from '../services/userPhotoService.js'
import { sendKycFile } from '../services/kycStorage.js'
import { loginBlockedUntil, recordLoginFailure, clearLoginFailures } from '../services/loginGuard.js'
import { describeWait, secondsUntil, tooManyRequests } from '../middlewares/rateLimit.js'

export const setupOwner = async (req, res, next) => {
  try {
    const result = await setupBusinessOwner(req.body)

    res.status(200).json({
      success: true,
      message: result.message,
      data: {
        verificationId: result.verificationId,
        expiresIn: result.expiresIn,
        channel: result.channel,
        message: result.message,
      },
    })
  } catch (error) {
    next(error)
  }
}

export const verifyOwnerSetup = async (req, res, next) => {
  try {
    const result = await verifyBusinessOwnerSetup(req.body)

    res.status(201).json({
      success: true,
      message: 'Business Owner account created successfully.',
      data: result,
    })
  } catch (error) {
    next(error)
  }
}

export const login = async (req, res, next) => {
  const guard = { identifier: req.body.identifier, ip: req.ip }

  try {
    const blockedUntil = await loginBlockedUntil(guard)
    if (blockedUntil) {
      const wait = secondsUntil(blockedUntil)
      return tooManyRequests(
        res,
        wait,
        `Too many wrong passwords. Try again in ${describeWait(wait)}, or use "Forgot password" to set a new one.`
      )
    }

    let result
    try {
      result = await loginUser(req.body)
    } catch (error) {
      if (error.statusCode === 401) await recordLoginFailure(guard)
      throw error
    }

    await clearLoginFailures(guard)

    const refresh = await startSession(result.user.id, result.sessionMs)
    // A view left over from an earlier sign-in on this browser is dropped.
    clearViewCookie(res)
    setAuthCookies(res, { accessToken: result.accessToken, refresh })
    if (result.isSupport) await logSupport({ _id: result.user.id, name: result.user.name, organization: result.user.organization }, 'SIGN_IN')

    res.status(200).json({
      success: true,
      message: 'Login successful.',
      data: {
        user: result.user,
      },
    })
  } catch (error) {
    next(error)
  }
}

export const getMe = async (req, res, next) => {
  try {
    res.status(200).json({
      success: true,
      data: {
        user: {
          id: req.user._id,
          name: req.user.name,
          phone: req.user.phone,
          email: req.user.email,
          role: req.user.role,
          organization: req.user.organization,
          profilePhoto: req.user.profilePhoto,
          isPhoneVerified: req.user.isPhoneVerified,
          isEmailVerified: req.user.isEmailVerified,
          status: req.user.status,
          isDemo: Boolean(req.user.isDemo),
          isSupport: Boolean(req.user.isSupport),
          // Set while the maintenance login is looking at this person's screens.
          support: req.support ? { name: req.support.name } : null,
        },
      },
    })
  } catch (error) {
    next(error)
  }
}

// Name only: phone, e-mail and role are never changed here.
export const updateMe = async (req, res, next) => {
  try {
    res.status(200).json({ success: true, message: 'Profile saved.', data: { user: await updateMyProfile(req.user, req.body) } })
  } catch (error) {
    next(error)
  }
}

export const myPhotoInfo = async (req, res, next) => {
  try {
    res.status(200).json({ success: true, data: await photoInfo(req.user) })
  } catch (error) {
    next(error)
  }
}

export const myPhotoFile = async (req, res, next) => {
  try {
    await sendKycFile(res, await findPhoto(req.user))
  } catch (error) {
    next(error)
  }
}

export const saveMyPhoto = async (req, res, next) => {
  try {
    res.status(201).json({ success: true, message: 'Picture saved.', data: await savePhoto(req.user, req.file) })
  } catch (error) {
    next(error)
  }
}

export const removeMyPhoto = async (req, res, next) => {
  try {
    res.status(200).json({ success: true, message: 'Picture removed.', data: await removePhoto(req.user) })
  } catch (error) {
    next(error)
  }
}

// A new access token for someone whose sign-in is still running.
export const refresh = async (req, res, next) => {
  try {
    const renewed = await renewSession(req.cookies.livana_refresh)
    setAuthCookies(res, renewed)
    res.status(200).json({ success: true, message: 'Signed in.' })
  } catch (error) {
    if (error.statusCode === 401) clearAuthCookies(res)
    next(error)
  }
}

export const logout = async (req, res, next) => {
  try {
    // Ends the sign-in on the server, not only in this browser.
    await endSession(req.cookies.livana_refresh)
    clearAuthCookies(res)

    res.status(200).json({
      success: true,
      message: 'Logout successful.',
    })
  } catch (error) {
    next(error)
  }
}

export const ownerTest = async (req, res) => {
  res.status(200).json({
    success: true,
    message: 'Business Owner authorization successful.',
    data: {
      userId: req.user._id,
      role: req.user.role,
      organization: req.user.organization,
    },
  })
}

export const forgotPassword = async (
  req,
  res,
  next
) => {
  try {
    await forgotPasswordService({
      email: req.body.email,
    })

    // Always the same answer, whether the email belongs to an account or not. The link itself only ever
    // goes to the account's email address.
    res.status(200).json({
      success: true,
      message:
        'If an account exists with this email, a password reset link has been sent.',
    })
  } catch (error) {
    next(error)
  }
}

export const resetPassword =
  async (req, res, next) => {
    try {
      await resetPasswordService({
        token: req.body.token,
        password: req.body.password,
      })

      res.status(200).json({
        success: true,
        message:
          'Password reset successfully. Please login again.',
      })
    } catch (error) {
      next(error)
    }
  }
// The sign-in page shows the guest buttons only when this says so.
export const demoStatus = (req, res) => res.json({ success: true, data: { enabled: isDemoEnabled() } })

export const demoLogin = async (req, res, next) => {
  try {
    const result = await demoLoginService(req.body)

    const refresh = await startSession(result.user.id, DEMO_SESSION_MS)
    setAuthCookies(res, { accessToken: result.accessToken, refresh })

    res.status(200).json({
      success: true,
      message: 'Signed in as a demo guest.',
      data: {
        user: result.user,
      },
    })
  } catch (error) {
    next(error)
  }
}
