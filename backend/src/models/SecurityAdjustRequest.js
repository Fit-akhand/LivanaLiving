import mongoose from 'mongoose'

export const SECURITY_ADJUST_STATUSES = ['WAITING', 'APPROVED', 'DECLINED', 'WITHDRAWN']

const securityAdjustRequestSchema = new mongoose.Schema(
  {
    organization: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
    property: { type: mongoose.Schema.Types.ObjectId, ref: 'Property', required: true, index: true },
    tenant: { type: mongoose.Schema.Types.ObjectId, ref: 'Tenant', required: true },
    deposit: { type: mongoose.Schema.Types.ObjectId, ref: 'Deposit', required: true },

    note: { type: String, trim: true, maxlength: 300, default: null },
    status: { type: String, enum: SECURITY_ADJUST_STATUSES, default: 'WAITING', index: true },
    open: { type: Boolean, default: true },
    askedAt: { type: Date, default: Date.now },

    decidedAt: { type: Date, default: null },
    decidedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    decidedByName: { type: String, default: null },
    reason: { type: String, trim: true, maxlength: 300, default: null },
    keepSecurity: { type: Boolean, default: false },
  },
  { timestamps: true }
)

// At most one open security-adjustment request per resident at a time.
securityAdjustRequestSchema.index(
  { tenant: 1 },
  {
    unique: true,
    name: 'open_security_adjust_per_tenant',
    partialFilterExpression: { open: true },
  }
)

export default mongoose.model('SecurityAdjustRequest', securityAdjustRequestSchema)
