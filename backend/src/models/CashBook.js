import mongoose from 'mongoose'

const { ObjectId } = mongoose.Schema.Types

// The cash one manager holds, counted from a day the owner chose. The money itself is worked out from payments,
// security, advances, bookings and expenses, so nothing is entered twice.
const cashBookSchema = new mongoose.Schema(
  {
    organization: { type: ObjectId, ref: 'Organization', required: true, index: true },
    manager: { type: ObjectId, ref: 'User', required: true, unique: true },
    startDay: { type: String, required: true }, // YYYY-MM-DD, India
    // What they held when that day began.
    startAmount: { type: Number, required: true, min: 0 },
    startedByName: { type: String, default: null },
    // Goes up with every handover, so two at the same moment cannot both use the same cash.
    turn: { type: Number, default: 0 },
  },
  { timestamps: true }
)

export default mongoose.models.CashBook || mongoose.model('CashBook', cashBookSchema)
