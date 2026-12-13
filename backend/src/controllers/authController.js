import Organization from '../models/Organization.js'
import PropertyManagerAssignment from '../models/PropertyManagerAssignment.js'
import StaffAssignment from '../models/StaffAssignment.js'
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
  try {
    const result = await loginUser(req.body)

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

// What this person may do, from their active property assignments (all properties together).
// Owners get null (everything), residents an empty list. The server still checks each request
// against its own property; this list only decides which menus and buttons the screen shows.
const grantedPermissions = async (user) => {
  if (user.role === 'BUSINESS_OWNER' || user.role === 'LANDLORD') return null
  const rows = user.role === 'PROPERTY_MANAGER'
    ? await PropertyManagerAssignment.find({ manager: user._id, status: 'ACTIVE' }).select('permissions').lean()
    : user.role === 'STAFF'
      ? await StaffAssignment.find({ staff: user._id, status: 'ACTIVE' }).select('permissions').lean()
      : []
  return [...new Set(rows.flatMap((r) => r.permissions || []))].sort()
}

export const getMe = async (req, res, next) => {
  try {
    const permissions = await grantedPermissions(req.user)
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
          permissions,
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

export const getOrganization = async (req, res, next) => {
  try {
    const org = req.user.organization
      ? await Organization.findById(req.user.organization).select('name legalName email phone address city state pincode').lean()
      : null
    res.status(200).json({ success: true, data: { organization: org } })
  } catch (error) {
    next(error)
  }
}

export const updateOrganization = async (req, res, next) => {
  try {
    if (!req.user.organization) {
      return res.status(400).json({ success: false, message: 'No organization linked to this account.' })
    }
    const updates = {}
    if (req.body.email !== undefined) updates.email = req.body.email || null
    if (req.body.phone !== undefined) updates.phone = req.body.phone || null
    if (req.body.name !== undefined) updates.name = req.body.name
    const org = await Organization.findByIdAndUpdate(
      req.user.organization,
      { $set: updates },
      { returnDocument: 'after' }
    ).select('name legalName email phone address city state pincode')
    res.status(200).json({ success: true, message: 'Organization details saved.', data: { organization: org } })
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
