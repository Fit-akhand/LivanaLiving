import mongoose from 'mongoose'

// A DigiLocker request in progress, so only the person who started it can collect the answer.
// It holds no identity data and is removed when finished or after a day.
const idCheckSchema = new mongoose.Schema(
  {
    organization: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', required: true },
    property: { type: mongoose.Schema.Types.ObjectId, ref: 'Property', required: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    requestId: { type: String, required: true, unique: true, maxlength: 100 },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: true }
)

idCheckSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 })

export default mongoose.models.IdCheck || mongoose.model('IdCheck', idCheckSchema)
