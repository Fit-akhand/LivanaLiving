import mongoose from 'mongoose'
import { EXPENSE_CATEGORIES } from '../constants/expenseCategories.js'

const expenseSchema = new mongoose.Schema(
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

    category: {
      type: String,
      enum: EXPENSE_CATEGORIES,
      required: true,
      index: true,
    },

    // What it was, when the category is Other.
    otherType: {
      type: String,
      trim: true,
      maxlength: 60,
      default: null,
    },

    amount: {
      type: Number,
      required: true,
      min: 1,
    },

    paymentMethod: {
      type: String,
      enum: [
        'CASH',
        'UPI',
        'BANK_TRANSFER',
        'CARD',
        'OTHER',
      ],
      required: true,
    },

    expenseDate: {
      type: Date,
      required: true,
    },

    description: {
      type: String,
      trim: true,
      maxlength: 500,
      default: null,
    },

    // The shop, person or place the money went to, e.g. "Sharma Electricals" or "Kitchen".
    paidTo: {
      type: String,
      trim: true,
      maxlength: 120,
      default: null,
    },

    receiptUrl: {
      type: String,
      trim: true,
      default: null,
    },

    receiptPublicId: {
      type: String,
      trim: true,
      default: null,
    },

    recordedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },

    // Who changed this entry after it was added, and what they changed. Names are kept as they were.
    updatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },

    history: [
      {
        _id: false,
        at: { type: Date, default: Date.now },
        by: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
        byName: { type: String, default: null },
        byRole: { type: String, default: null },
        changes: [{ _id: false, field: String, from: mongoose.Schema.Types.Mixed, to: mongoose.Schema.Types.Mixed }],
      },
    ],

    status: {
      type: String,
      enum: [
        'ACTIVE',
        'VOIDED',
      ],
      default: 'ACTIVE',
      index: true,
    },

    voidedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },

    voidedAt: {
      type: Date,
      default: null,
    },

    voidReason: {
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

expenseSchema.index({
  organization: 1,
  property: 1,
  expenseDate: -1,
})

expenseSchema.index({
  property: 1,
  category: 1,
  status: 1,
})

const Expense = mongoose.model(
  'Expense',
  expenseSchema
)

export default Expense