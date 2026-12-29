import mongoose from 'mongoose'

const { ObjectId } = mongoose.Schema.Types

// A question from the accountant, and what was answered.
const accountQuestionSchema = new mongoose.Schema(
  {
    organization: { type: ObjectId, ref: 'Organization', required: true },
    property: { type: ObjectId, ref: 'Property', default: null },
    about: { type: String, enum: ['EXPENSE', 'BANK_LINE', 'CASH', 'OTHER'], required: true },
    expense: { type: ObjectId, ref: 'Expense', default: null },
    bankLine: { type: ObjectId, default: null },
    manager: { type: ObjectId, ref: 'User', default: null },
    // What it was about, in words, as it was when asked.
    subject: { type: String, required: true, maxlength: 200 },
    to: { type: ObjectId, ref: 'User', required: true },
    toName: { type: String, default: null },
    askedBy: { type: ObjectId, ref: 'User', required: true },
    askedByName: { type: String, default: null },
    status: { type: String, enum: ['WAITING', 'ANSWERED', 'SETTLED'], default: 'WAITING' },
    messages: [{ _id: false, by: { type: ObjectId, ref: 'User' }, byName: String, text: { type: String, maxlength: 1000 }, at: { type: Date, default: Date.now } }],
    settledByName: { type: String, default: null },
    settledAt: { type: Date, default: null },
  },
  { timestamps: true }
)
accountQuestionSchema.index({ organization: 1, status: 1, updatedAt: -1 })
accountQuestionSchema.index({ expense: 1 })

export default mongoose.models.AccountQuestion || mongoose.model('AccountQuestion', accountQuestionSchema)
