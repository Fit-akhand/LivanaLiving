import mongoose from 'mongoose'

const { ObjectId } = mongoose.Schema.Types

// Which days of an account were read from a file. The file itself is never sent here.
const bankStatementSchema = new mongoose.Schema(
  {
    organization: { type: ObjectId, ref: 'Organization', required: true, index: true },
    account: { type: ObjectId, ref: 'BankAccount', required: true },
    from: { type: String, required: true }, // YYYY-MM-DD
    to: { type: String, required: true },
    lines: { type: Number, default: 0 },
    moneyIn: { type: Number, default: 0 },
    moneyOut: { type: Number, default: 0 },
    by: { type: ObjectId, ref: 'User' },
    byName: { type: String, default: null },
  },
  { timestamps: true }
)
bankStatementSchema.index({ account: 1, from: 1 })

export default mongoose.models.BankStatement || mongoose.model('BankStatement', bankStatementSchema)
