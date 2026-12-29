import mongoose from 'mongoose'
import { lockMonths } from './monthLock.js'
import { ID_TYPES, kycDocumentSchema } from './Tenant.js'

export const BOOKING_STATUSES = ['PENDING', 'CONFIRMED', 'CANCELLED', 'EXPIRED', 'COMPLETED']
// A booking in one of these states keeps its bed held.
export const OPEN_BOOKING_STATUSES = ['PENDING', 'CONFIRMED']
export const MONEY_METHODS = ['CASH', 'UPI', 'BANK_TRANSFER', 'OTHER']

const { ObjectId } = mongoose.Schema.Types

// Money received against a booking, before the person is a tenant.
const receiptSchema = new mongoose.Schema(
  {
    amount: { type: Number, required: true, min: 1 },
    method: { type: String, enum: MONEY_METHODS, required: true },
    reference: { type: String, trim: true, maxlength: 100, default: null },
    receivedOn: { type: String, required: true }, // YYYY-MM-DD
    recordedBy: { type: ObjectId, ref: 'User', default: null },
    recordedByName: { type: String, default: null },
    at: { type: Date, default: Date.now },
  },
  { _id: true }
)

const bookingSchema = new mongoose.Schema(
  {
    organization: { type: ObjectId, ref: 'Organization', required: true, index: true },
    property: { type: ObjectId, ref: 'Property', required: true, index: true },
    enquiry: { type: ObjectId, ref: 'Enquiry', default: null },

    // Set at move-in. Until then the person is described by `guest`.
    tenant: { type: ObjectId, ref: 'Tenant', default: null, index: true },
    guest: {
      name: { type: String, trim: true, maxlength: 100, default: null },
      phone: { type: String, trim: true, maxlength: 20, default: null },
      email: { type: String, trim: true, lowercase: true, maxlength: 120, default: null },
      gender: { type: String, enum: ['MALE', 'FEMALE', 'OTHER', null], default: null },
    },

    // The bed may be chosen later, at move-in.
    room: { type: ObjectId, ref: 'Room', default: null },
    bed: { type: ObjectId, ref: 'Bed', default: null },
    sharing: { type: String, enum: ['SINGLE', 'DOUBLE', 'TRIPLE', 'DORMITORY', 'ANY', null], default: null },

    bookingDate: { type: Date, required: true, default: Date.now },
    expectedMoveInDate: { type: Date, required: true },
    expectedMoveOutDate: { type: Date, default: null },

    // Agreed terms. The expected move-out date is when the agreement ends, worked out from these.
    agreementMonths: { type: Number, min: 1, max: 60, default: 11 },
    lockInMonths: { type: Number, min: 0, max: 60, default: 11 },
    monthlyRent: { type: Number, min: 0, default: 0 },
    depositAmount: { type: Number, min: 0, default: 0 },
    // The listed price and deposit of the bed when it was chosen (null = none was given), and every time
    // someone agreed a different amount.
    listPrice: { type: Number, min: 0, default: null },
    listDeposit: { type: Number, min: 0, default: null },
    priceChanges: {
      type: [{
        _id: false,
        field: { type: String, enum: ['monthlyRent', 'depositAmount'], required: true },
        from: { type: Number, default: null },
        to: { type: Number, required: true },
        listed: { type: Number, default: null },
        stage: { type: String, enum: ['BOOKING', 'EDIT', 'MOVE_IN'], required: true },
        by: { type: ObjectId, ref: 'User', default: null },
        byName: { type: String, default: null },
        at: { type: Date, default: Date.now },
      }],
      default: [],
    },
    // Booking token that was asked for.
    amount: { type: Number, min: 0, default: 0 },
    receipts: { type: [receiptSchema], default: [] },
    paymentStatus: { type: String, enum: ['UNPAID', 'PARTIAL', 'PAID'], default: 'UNPAID', index: true },

    // ID details and photos taken while booking; moved to the tenant profile at move-in.
    kyc: {
      details: {
        fatherName: { type: String, trim: true, maxlength: 100, default: null },
        motherName: { type: String, trim: true, maxlength: 100, default: null },
        singleNameOk: { type: Boolean, default: false },
        dateOfBirth: { type: Date, default: null },
        permanentAddress: { type: String, trim: true, maxlength: 400, default: null },
        idType: { type: String, enum: [...ID_TYPES, null], default: null },
        // Only the last four characters of the ID number are kept.
        idLast4: { type: String, trim: true, maxlength: 4, default: null },
      },
      documents: { type: [kycDocumentSchema], default: [] },
    },

    status: { type: String, enum: BOOKING_STATUSES, default: 'PENDING', index: true },
    notes: { type: String, trim: true, maxlength: 2000, default: '' },

    createdBy: { type: ObjectId, ref: 'User', required: true },
    confirmedBy: { type: ObjectId, ref: 'User', default: null },
    confirmedAt: { type: Date, default: null },

    cancelledBy: { type: ObjectId, ref: 'User', default: null },
    cancelledAt: { type: Date, default: null },
    cancellationReason: { type: String, trim: true, maxlength: 1000, default: '' },
    refund: {
      amount: { type: Number, min: 0, default: 0 },
      method: { type: String, enum: [...MONEY_METHODS, null], default: null },
      on: { type: String, default: null },
    },

    // Move-in. `checkInStartedAt` stops two people moving the same booking in at once.
    checkInStartedAt: { type: Date, default: null },
    checkedInAt: { type: Date, default: null },
    checkedInBy: { type: ObjectId, ref: 'User', default: null },
    allocation: { type: ObjectId, ref: 'Allocation', default: null },
  },
  { timestamps: true }
)

bookingSchema.index({ organization: 1, property: 1, status: 1 })
bookingSchema.index({ organization: 1, tenant: 1, status: 1 })
bookingSchema.index({ organization: 1, expectedMoveInDate: 1 })

// Only one open booking can hold a bed.
bookingSchema.index(
  { bed: 1 },
  {
    unique: true,
    name: 'one_open_booking_per_bed',
    partialFilterExpression: { bed: { $type: 'objectId' }, status: { $in: OPEN_BOOKING_STATUSES } },
  }
)

lockMonths(bookingSchema, 'Booking')

export default mongoose.models.Booking || mongoose.model('Booking', bookingSchema)
