import mongoose from 'mongoose'

// A bank account of the business, by name only. Its number is never kept.
const bankAccountSchema = new mongoose.Schema(
  {
    organization: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 60 },
    on: { type: Boolean, default: true },
  },
  { timestamps: true }
)

export default mongoose.models.BankAccount || mongoose.model('BankAccount', bankAccountSchema)
