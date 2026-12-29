import mongoose from 'mongoose'

const { ObjectId } = mongoose.Schema.Types

// Cash an accountant counted with a manager. Only written down: the cash book does not change.
const cashCountSchema = new mongoose.Schema(
  {
    organization: { type: ObjectId, ref: 'Organization', required: true, index: true },
    manager: { type: ObjectId, ref: 'User', required: true },
    day: { type: String, required: true }, // YYYY-MM-DD, India
    expected: { type: Number, required: true },
    counted: { type: Number, required: true, min: 0 },
    note: { type: String, trim: true, maxlength: 300, default: null },
    by: { type: ObjectId, ref: 'User', required: true },
    byName: { type: String, default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
)
cashCountSchema.index({ manager: 1, createdAt: -1 })

export default mongoose.models.CashCount || mongoose.model('CashCount', cashCountSchema)
