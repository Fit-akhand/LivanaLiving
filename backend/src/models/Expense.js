import mongoose from 'mongoose'
import { lockMonths } from './monthLock.js'
import { EXPENSE_CATEGORIES } from '../constants/expenseCategories.js'
import proofSchema from './proofSchema.js'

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

    // Whose money it was. Online: the one name from Rent rules, as it was that day. Cash: the person who
    // spent it. Null on older entries: shown as "Not written".
    paidBy: {
      type: new mongoose.Schema(
        {
          kind: { type: String, enum: ['ONLINE', 'OWNER', 'MANAGER', 'EMPLOYEE'], required: true },
          user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
          employee: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', default: null },
          name: { type: String, required: true, trim: true, maxlength: 100 },
        },
        { _id: false }
      ),
      default: null,
    },

    // SALARY only: whose, for which month (YYYY-MM), and where it was entered. Older ones have none.
    salaryOf: {
      type: new mongoose.Schema(
        {
          employee: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', required: true },
          name: { type: String, trim: true, maxlength: 100 },
          month: { type: String, required: true },
          source: { type: String, enum: ['DIRECT', 'PAYROLL', 'ADVANCE'], required: true },
        },
        { _id: false }
      ),
      default: null,
    },

    // The accountant looked at it and said it is right. `of` is what was seen (utils/accountRules.js): when the
    // entry no longer matches it, the check has fallen away.
    check: {
      type: new mongoose.Schema(
        { of: { type: String, required: true }, at: Date, by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }, byName: String },
        { _id: false }
      ),
      default: null,
    },

    // UPI, bank or card reference. Optional.
    transactionNumber: {
      type: String,
      trim: true,
      maxlength: 60,
      default: null,
    },

    // Photos or PDFs of the bill. Private: only reachable through a signed-in route. A bill that is taken
    // off stays here with who did it.
    bills: [
      {
        file: { type: proofSchema, required: true, select: false },
        mimeType: { type: String, default: null },
        addedByName: { type: String, default: null },
        addedAt: { type: Date, default: Date.now },
        removedAt: { type: Date, default: null },
      },
    ],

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

expenseSchema.index({ 'salaryOf.employee': 1, 'salaryOf.month': 1 }, { sparse: true })

lockMonths(expenseSchema, 'Expense')

const Expense = mongoose.model(
  'Expense',
  expenseSchema
)

export default Expense