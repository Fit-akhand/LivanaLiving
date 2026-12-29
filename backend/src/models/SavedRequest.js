import mongoose from 'mongoose'

// One row per money form that was saved, so pressing Save twice (or trying again after a lost connection)
// gives back what was saved the first time. Kept 30 days.
const savedRequestSchema = new mongoose.Schema(
  {
    organization: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', required: true },
    key: { type: String, required: true, maxlength: 80 },
    // A hash of who saved it, what kind of save it was and what was typed.
    fingerprint: { type: String, required: true },
    result: { type: mongoose.Schema.Types.Mixed, default: null },
    createdAt: { type: Date, default: Date.now, expires: 30 * 24 * 60 * 60 },
  },
  { minimize: false }
)

savedRequestSchema.index({ organization: 1, key: 1 }, { unique: true, name: 'one_save_per_key' })

export default mongoose.models.SavedRequest || mongoose.model('SavedRequest', savedRequestSchema)
