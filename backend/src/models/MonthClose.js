import mongoose from 'mongoose'

const { ObjectId } = mongoose.Schema.Types

// The accounts of one property for one month. SENT waits for the owner, CLOSED is approved: both lock the
// month (models/monthLock.js). OPEN again after it was taken back, sent back or opened.
const monthCloseSchema = new mongoose.Schema(
  {
    organization: { type: ObjectId, ref: 'Organization', required: true, index: true },
    property: { type: ObjectId, ref: 'Property', required: true },
    month: { type: String, required: true, match: /^\d{4}-(0[1-9]|1[0-2])$/ },
    status: { type: String, enum: ['OPEN', 'SENT', 'CLOSED'], default: 'OPEN' },
    // The figures as they were when sent (services/monthFigures.js).
    figures: { type: mongoose.Schema.Types.Mixed, default: null },
    sentBy: { type: ObjectId, ref: 'User', default: null },
    history: [{ _id: false, action: { type: String, enum: ['SENT', 'TAKEN_BACK', 'SENT_BACK', 'APPROVED', 'OPENED'] }, by: { type: ObjectId, ref: 'User' }, byName: String, note: { type: String, maxlength: 500, default: null }, at: { type: Date, default: Date.now } }],
  },
  { timestamps: true }
)
monthCloseSchema.index({ property: 1, month: 1 }, { unique: true })

export const LOCKED = ['SENT', 'CLOSED']
export default mongoose.models.MonthClose || mongoose.model('MonthClose', monthCloseSchema)
