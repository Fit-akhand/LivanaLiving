import mongoose from 'mongoose'

const { ObjectId } = mongoose.Schema.Types

// Cash a manager gave to the owner. It stays with the manager until the owner says it was received.
const cashHandoverSchema = new mongoose.Schema(
  {
    organization: { type: ObjectId, ref: 'Organization', required: true, index: true },
    manager: { type: ObjectId, ref: 'User', required: true },
    amount: { type: Number, required: true, min: 1 },
    day: { type: String, required: true }, // YYYY-MM-DD, India
    note: { type: String, trim: true, maxlength: 200, default: null },
    status: { type: String, enum: ['WAITING', 'RECEIVED', 'REFUSED'], default: 'WAITING' },
    by: { type: ObjectId, ref: 'User', required: true },
    byName: { type: String, default: null },
    decidedByName: { type: String, default: null },
    decidedAt: { type: Date, default: null },
    reason: { type: String, trim: true, maxlength: 200, default: null },
  },
  { timestamps: true }
)
cashHandoverSchema.index({ manager: 1, day: -1 })

export default mongoose.models.CashHandover || mongoose.model('CashHandover', cashHandoverSchema)
