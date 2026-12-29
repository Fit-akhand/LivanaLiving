import mongoose from 'mongoose'
import { EXPLAIN_REASONS } from '../utils/statementRules.js'

const { ObjectId } = mongoose.Schema.Types

// One line of a bank statement: day, amount, direction and transaction numbers, and nothing else of what the
// bank wrote. A line that is in two overlapping files is kept once and belongs to both.
const bankLineSchema = new mongoose.Schema(
  {
    organization: { type: ObjectId, ref: 'Organization', required: true },
    account: { type: ObjectId, ref: 'BankAccount', required: true },
    statements: [{ type: ObjectId, ref: 'BankStatement' }],
    key: { type: String, required: true },
    day: { type: String, required: true },
    amount: { type: Number, required: true, min: 0.01 },
    out: { type: Boolean, default: false },
    refs: [{ type: String, maxlength: 40 }],
    // Entries a person chose for it. `mark` is what the entry said then: when it changes, the line opens again.
    entries: { type: [{ _id: false, key: String, mark: String }], default: undefined },
    explained: { type: new mongoose.Schema({ reason: { type: String, enum: EXPLAIN_REASONS }, note: { type: String, maxlength: 300, default: null } }, { _id: false }), default: null },
    answeredByName: { type: String, default: null },
    answeredAt: { type: Date, default: null },
  },
  { timestamps: true }
)
bankLineSchema.index({ account: 1, key: 1 }, { unique: true })
bankLineSchema.index({ organization: 1, day: 1 })
bankLineSchema.index({ statements: 1 })
// One entry never answers for two bank lines.
bankLineSchema.index({ organization: 1, 'entries.key': 1 }, { unique: true, name: 'one_line_per_entry', partialFilterExpression: { 'entries.key': { $type: 'string' } } })

export default mongoose.models.BankLine || mongoose.model('BankLine', bankLineSchema)
