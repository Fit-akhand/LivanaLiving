import mongoose from 'mongoose'
import { lockMonths } from './monthLock.js'

// Rent paid early. The owner or a manager takes it, it pays coming rent by itself, and what is left can be
// given back. Entries are never deleted: a wrong one is cancelled, with the reason kept.
const person = {
  by: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  byName: { type: String, default: null },
  byRole: { type: String, default: null },
}

const advanceSchema = new mongoose.Schema(
  {
    organization: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
    property: { type: mongoose.Schema.Types.ObjectId, ref: 'Property', required: true, index: true },
    tenant: { type: mongoose.Schema.Types.ObjectId, ref: 'Tenant', required: true, index: true },

    amount: { type: Number, required: true, min: 1 },
    method: { type: String, enum: ['CASH', 'UPI', 'BANK_TRANSFER', 'OTHER'], required: true },
    reference: { type: String, trim: true, maxlength: 100, default: null },
    receivedOn: { type: String, required: true }, // YYYY-MM-DD
    // The first month's rent this money may pay. It never pays an older month.
    forMonth: { type: String, match: /^\d{4}-(0[1-9]|1[0-2])$/, default: null },
    note: { type: String, trim: true, maxlength: 200, default: null },
    receiptNumber: { type: String, required: true },
    takenBy: person,

    used: { type: Number, default: 0, min: 0 },
    returned: { type: Number, default: 0, min: 0 },
    balance: { type: Number, required: true, min: 0 },

    applied: [
      {
        amount: { type: Number, required: true, min: 1 },
        due: { type: mongoose.Schema.Types.ObjectId, ref: 'RentDue', required: true },
        billingMonth: { type: String, required: true },
        payment: { type: mongoose.Schema.Types.ObjectId, ref: 'Payment', required: true },
        at: { type: Date, default: Date.now },
      },
    ],
    returns: [
      {
        amount: { type: Number, required: true, min: 1 },
        method: { type: String, enum: ['CASH', 'UPI', 'BANK_TRANSFER', 'OTHER'], required: true },
        returnedOn: { type: String, required: true },
        note: { type: String, trim: true, maxlength: 200, default: null },
        ...person,
      },
    ],

    // Changes made after it was taken: who, when, and what the entry looked like before.
    history: [
      {
        _id: false,
        at: { type: Date, default: Date.now },
        ...person,
        change: { type: String, maxlength: 300 },
        undone: { type: Number, default: 0 },
      },
    ],

    status: { type: String, enum: ['ACTIVE', 'CANCELLED'], default: 'ACTIVE', index: true },
    cancelled: { ...person, at: { type: Date, default: null }, reason: { type: String, trim: true, maxlength: 200, default: null } },
  },
  { timestamps: true }
)

advanceSchema.index({ organization: 1, receivedOn: -1 })

lockMonths(advanceSchema, 'Advance')

export default mongoose.models.Advance || mongoose.model('Advance', advanceSchema)
