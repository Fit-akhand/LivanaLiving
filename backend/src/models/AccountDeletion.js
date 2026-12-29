import mongoose from 'mongoose'

const { ObjectId } = mongoose.Schema.Types

// A resident asking to have their account deleted. The owner answers; the resident may take it back before that.
const accountDeletionSchema = new mongoose.Schema(
  {
    organization: { type: ObjectId, ref: 'Organization', required: true },
    property: { type: ObjectId, ref: 'Property', required: true },
    tenant: { type: ObjectId, ref: 'Tenant', required: true },
    user: { type: ObjectId, ref: 'User', required: true },
    note: { type: String, trim: true, maxlength: 300, default: null },
    status: { type: String, enum: ['WAITING', 'APPROVED', 'DECLINED', 'WITHDRAWN'], default: 'WAITING' },
    askedAt: { type: Date, default: Date.now },
    decidedAt: { type: Date, default: null },
    decidedBy: { type: ObjectId, ref: 'User', default: null },
    decidedByName: { type: String, default: null },
    reason: { type: String, trim: true, maxlength: 300, default: null },
    idPapersRemoved: { type: Boolean, default: false },
  },
  { timestamps: true }
)

accountDeletionSchema.index({ organization: 1, status: 1, askedAt: -1 })
accountDeletionSchema.index({ user: 1 }, { unique: true, name: 'one_waiting_deletion_per_person', partialFilterExpression: { status: 'WAITING' } })

export default mongoose.model('AccountDeletion', accountDeletionSchema)
