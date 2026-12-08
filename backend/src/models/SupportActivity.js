import mongoose from 'mongoose'

const { ObjectId } = mongoose.Schema.Types

// What the maintenance login did, for the owner to see. No form contents are kept. Rows are only added.
const supportActivitySchema = new mongoose.Schema(
  {
    organization: { type: ObjectId, ref: 'Organization', required: true },
    user: { type: ObjectId, ref: 'User', required: true },
    userName: { type: String, default: null },
    action: { type: String, enum: ['SIGN_IN', 'VIEW_AS', 'CHANGE', 'REFUSED'], required: true },
    detail: { type: String, maxlength: 300, default: '' },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
)

supportActivitySchema.index({ organization: 1, createdAt: -1 })

export default mongoose.models.SupportActivity || mongoose.model('SupportActivity', supportActivitySchema)
