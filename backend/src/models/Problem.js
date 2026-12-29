import mongoose from 'mongoose'

// A server failure, found again by the code the person saw. Cleaned of personal details; kept 30 days.
const problemSchema = new mongoose.Schema({
  code: { type: String, required: true, index: true },
  // Empty when nobody was signed in (the sign-in page, a public page).
  organization: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', default: null },
  role: { type: String, default: null },
  method: { type: String, required: true },
  path: { type: String, required: true, maxlength: 200 },
  message: { type: String, required: true, maxlength: 300 },
  createdAt: { type: Date, default: Date.now, expires: 30 * 24 * 60 * 60 },
})

problemSchema.index({ organization: 1, createdAt: -1 })

export default mongoose.models.Problem || mongoose.model('Problem', problemSchema)
