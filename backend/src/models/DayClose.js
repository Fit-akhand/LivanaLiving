import mongoose from 'mongoose'

const { ObjectId } = mongoose.Schema.Types
const money = { type: Number, default: 0 }

// A day closed by a manager, with what the page said at that moment. Closing locks nothing. The day can be
// closed again; the earlier closings are kept.
const dayCloseSchema = new mongoose.Schema(
  {
    organization: { type: ObjectId, ref: 'Organization', required: true, index: true },
    property: { type: ObjectId, ref: 'Property', required: true },
    day: { type: String, required: true }, // YYYY-MM-DD, India
    closedBy: { type: ObjectId, ref: 'User', required: true },
    closedByName: { type: String, default: null },
    note: { type: String, trim: true, maxlength: 500, default: null },
    totals: { collection: money, expenses: money, givenBack: money },
    // Only for a manager whose cash is counted.
    cash: {
      type: new mongoose.Schema({ expected: Number, counted: Number, reason: { type: String, maxlength: 300, default: null } }, { _id: false }),
      default: null,
    },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
)
dayCloseSchema.index({ property: 1, day: 1, createdAt: -1 })

export default mongoose.models.DayClose || mongoose.model('DayClose', dayCloseSchema)
