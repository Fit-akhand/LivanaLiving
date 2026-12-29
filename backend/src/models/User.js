import mongoose from 'mongoose'
import proofSchema from './proofSchema.js'

const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 100,
    },

    phone: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      index: true,
    },

    // Optional but unique. Someone added by phone alone keeps no e-mail field at all: a stored null or ""
    // would clash with the next such person in the unique index.
    email: {
      type: String,
      trim: true,
      lowercase: true,
      unique: true,
      sparse: true,
      set: (value) => (value == null || String(value).trim() === '' ? undefined : value),
    },

    passwordHash: {
      type: String,
      select: false,
    },

    role: {
      type: String,
      enum: [
        'BUSINESS_OWNER',
        'LANDLORD',
        'PROPERTY_MANAGER',
        'STAFF',
        'TENANT',
        // Checks the accounts of chosen properties. See utils/accountantRules.js.
        'ACCOUNTANT',
        // Only the page /admin. Made by scripts/createPlatformAdmin.js, belongs to no organization.
        'PLATFORM_ADMIN',
      ],
      required: true,
    },

    organization: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Organization',
      default: null,
    },

    profilePhoto: {
      type: String,
      default: null,
    },

    // The picture people choose for themselves. Kept out of ordinary answers; reached through /auth/me/photo.
    profilePicture: {
      type: proofSchema,
      select: false,
      default: undefined,
    },

    profilePictureAt: {
      type: Date,
      default: null,
    },

    isPhoneVerified: {
      type: Boolean,
      default: false,
    },

    isEmailVerified: {
      type: Boolean,
      default: false,
    },

    tokenVersion: {
      type: Number,
      default: 0,
    },

    status: {
      type: String,
      enum: [
        'INVITED',
        'PENDING_VERIFICATION',
        'ACTIVE',
        'SUSPENDED',
        'DEACTIVATED',
      ],
      default: 'PENDING_VERIFICATION',
    },

    // Shared guest accounts used by the public demo login. They are read-only.
    isDemo: {
      type: Boolean,
      default: false,
      index: true,
    },

    // The maintenance login of whoever looks after the app. It sees what the owner sees, within the limits in
    // utils/supportRules.js. The owner can switch it off.
    isSupport: {
      type: Boolean,
      default: false,
    },

    lastLoginAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
  }
)

const User = mongoose.model('User', userSchema)

export default User