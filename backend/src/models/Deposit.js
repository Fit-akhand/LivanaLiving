import mongoose from 'mongoose'
import { lockMonths } from './monthLock.js'
import proofSchema from './proofSchema.js'

// The security deposit a tenant paid when moving in, any mid-stay rent adjustments, and what happened when they left.
const depositSchema = new mongoose.Schema(
  {
    organization: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
    property: { type: mongoose.Schema.Types.ObjectId, ref: 'Property', required: true, index: true },
    tenant: { type: mongoose.Schema.Types.ObjectId, ref: 'Tenant', required: true, unique: true },

    // `amount` is what has been received: 0 when all of it is still to come. `agreedAmount` is the full security.
    amount: { type: Number, required: true, min: 0 },
    agreedAmount: { type: Number, min: 0, default: null },
    // Money already taken out of the held security for rent while the resident still lives here.
    adjusted: { type: Number, min: 0, default: 0 },
    adjustments: [
      {
        due: { type: mongoose.Schema.Types.ObjectId, ref: 'RentDue', default: null },
        payment: { type: mongoose.Schema.Types.ObjectId, ref: 'Payment', default: null },
        billingMonth: { type: String, default: null },
        amount: { type: Number, required: true, min: 1 },
        note: { type: String, trim: true, maxlength: 300, required: true },
        by: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
        byName: { type: String, default: null },
        at: { type: Date, default: Date.now },
      },
    ],
    receipts: [
      {
        amount: { type: Number, required: true, min: 1 },
        method: { type: String, enum: ['CASH', 'UPI', 'BANK_TRANSFER', 'OTHER'], required: true },
        reference: { type: String, trim: true, maxlength: 100, default: null },
        receivedOn: { type: String, required: true },
        recordedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
        recordedByName: { type: String, default: null },
        note: { type: String, trim: true, maxlength: 100, default: null },
      },
    ],
    receivedOn: { type: String, required: true }, // YYYY-MM-DD
    method: { type: String, enum: ['CASH', 'UPI', 'BANK_TRANSFER', 'OTHER'], default: 'CASH' },
    notes: { type: String, trim: true, maxlength: 300, default: null },

    proof: { type: proofSchema, select: false, default: undefined },
    hasProof: { type: Boolean, default: false },

    status: { type: String, enum: ['HELD', 'SETTLED'], default: 'HELD', index: true },

    // Filled in when the tenant leaves.
    settlement: {
      settledOn: { type: String, default: null },
      rentAdjusted: { type: Number, default: 0 },
      forfeited: { type: Number, default: 0 },
      deductions: [{ reason: { type: String, trim: true, maxlength: 200 }, amount: { type: Number, min: 1 } }],
      deductionsTotal: { type: Number, default: 0 },
      refundAmount: { type: Number, default: 0 },
      refundMethod: { type: String, enum: ['CASH', 'UPI', 'BANK_TRANSFER', 'OTHER'], default: null },
      stillOwed: { type: Number, default: 0 },
      settledBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    },

    recordedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true }
)

lockMonths(depositSchema, 'Deposit')

export default mongoose.model('Deposit', depositSchema)
