import mongoose from 'mongoose'
import { lockMonths } from './monthLock.js'
import proofSchema from './proofSchema.js'

const paymentSchema = new mongoose.Schema(
  {
    organization: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Organization',
      required: true,
      index: true,
    },

    property: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Property',
      required: true,
      index: true,
    },

    tenant: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Tenant',
      required: true,
      index: true,
    },

    rentDue: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'RentDue',
      required: true,
      index: true,
    },

    amount: {
      type: Number,
      required: true,
      min: 1,
    },

    method: {
      type: String,
      enum: ['CASH', 'UPI', 'ONLINE'],
      required: true,
    },

    status: {
      type: String,
      enum: [
        'PENDING',
        'VERIFIED',
        'REJECTED',
      ],
      default: 'PENDING',
      index: true,
    },

    // The resident's optional photo of the payment. Where it is stored is not sent to anyone; `hasProof`
    // says that there is one.
    hasProof: {
      type: Boolean,
      default: false,
    },

    proof: {
      type: proofSchema,
      select: false,
      default: undefined,
    },

    // Fixes made after the payment was recorded: who, when, and what it was before.
    corrections: [
      {
        _id: false,
        at: { type: Date, default: Date.now },
        by: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
        byName: { type: String, default: null },
        before: { type: mongoose.Schema.Types.Mixed, default: null },
        after: { type: mongoose.Schema.Types.Mixed, default: null },
      },
    ],

    // Set when this rent was paid out of the resident's advance.
    advance: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Advance',
      default: null,
    },

    // Issued when the payment is verified, e.g. LL-2026-000123.
    receiptNumber: {
      type: String,
      default: null,
    },

    transactionReference: {
      type: String,
      trim: true,
      maxlength: 100,
      default: null,
    },

    paymentDate: {
      type: Date,
      required: true,
    },

    notes: {
      type: String,
      trim: true,
      maxlength: 500,
      default: null,
    },

    recordedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },

    verifiedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },

    verifiedAt: {
      type: Date,
      default: null,
    },
    rejectedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },

    rejectedAt: {
      type: Date,
      default: null,
    },

    rejectionReason: {
      type: String,
      trim: true,
      maxlength: 500,
      default: null,
    },

  },
  {
    timestamps: true,
  }
)

paymentSchema.index({
  organization: 1,
  property: 1,
  tenant: 1,
})

paymentSchema.index({
  rentDue: 1,
  status: 1,
})

// The reports and dashboard read payments by property and date.
paymentSchema.index({ organization: 1, property: 1, paymentDate: 1 })

// The Payments page lists the newest first.
paymentSchema.index({ organization: 1, property: 1, createdAt: -1 })

lockMonths(paymentSchema, 'Payment')

const Payment = mongoose.model(
  'Payment',
  paymentSchema
)

export default Payment