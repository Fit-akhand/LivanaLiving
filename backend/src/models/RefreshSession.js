import mongoose from 'mongoose'

const { ObjectId } = mongoose.Schema.Types

// One refresh token. Using it replaces it with a new one in the same "family" (one sign-in on one device).
// Only a fingerprint is stored, so a copy of the database cannot be used to sign in.
const refreshSessionSchema = new mongoose.Schema(
  {
    user: { type: ObjectId, ref: 'User', required: true, index: true },
    family: { type: String, required: true, index: true },
    tokenHash: { type: String, required: true, unique: true },
    // The same for every token of a sign-in: renewing never makes it last longer.
    expiresAt: { type: Date, required: true },
    // The account's version at sign-in. A password reset raises it and ends the sign-in.
    tokenVersion: { type: Number, default: 0 },
    usedAt: { type: Date, default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
)

// Old sign-ins delete themselves.
refreshSessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 })

export default mongoose.models.RefreshSession || mongoose.model('RefreshSession', refreshSessionSchema)
