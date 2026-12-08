import mongoose from 'mongoose'
import proofSchema from './proofSchema.js'

const { ObjectId } = mongoose.Schema.Types

// A request made on a public page: "I have paid the token, please keep a bed for me". No bed is held until
// someone has seen the money in the bank and approves it, which turns it into an ordinary booking.
export const RESERVATION_STATUSES = ['PENDING', 'CHECKING', 'APPROVED', 'REJECTED']
export const WAITING_STATUSES = ['PENDING', 'CHECKING']

const reservationSchema = new mongoose.Schema(
  {
    organization: { type: ObjectId, ref: 'Organization', required: true },
    property: { type: ObjectId, ref: 'Property', required: true },
    name: { type: String, required: true, trim: true, maxlength: 100 },
    // Ten digits, as bookings and residents keep it.
    phone: { type: String, required: true, trim: true, maxlength: 20 },
    gender: { type: String, enum: ['MALE', 'FEMALE', 'OTHER'], required: true },
    sharing: { type: String, enum: ['SINGLE', 'DOUBLE', 'TRIPLE', 'DORMITORY'], required: true },
    moveInDay: { type: String, required: true }, // YYYY-MM-DD
    // The token asked for when they paid.
    amount: { type: Number, required: true, min: 1 },
    utr: { type: String, required: true, trim: true, maxlength: 12 },
    status: { type: String, enum: RESERVATION_STATUSES, default: 'PENDING' },
    // Their optional photo of the payment.
    hasProof: { type: Boolean, default: false },
    proof: { type: proofSchema, select: false, default: undefined },
    // Only a fingerprint of the private status link is kept.
    tokenHash: { type: String, required: true, unique: true },
    checkingSince: { type: Date, default: null },
    booking: { type: ObjectId, ref: 'Booking', default: null },
    decidedBy: { type: ObjectId, ref: 'User', default: null },
    decidedByName: { type: String, default: null },
    decidedAt: { type: Date, default: null },
    rejectReason: { type: String, trim: true, maxlength: 300, default: '' },
  },
  { timestamps: true }
)

reservationSchema.index({ organization: 1, property: 1, status: 1, createdAt: -1 })
// One payment can ask for one bed.
reservationSchema.index({ organization: 1, utr: 1 }, { unique: true, name: 'one_live_request_per_payment', partialFilterExpression: { status: { $in: ['PENDING', 'CHECKING', 'APPROVED'] } } })
// One request waiting per person and property.
reservationSchema.index({ property: 1, phone: 1 }, { unique: true, name: 'one_waiting_request_per_phone', partialFilterExpression: { status: { $in: WAITING_STATUSES } } })

export default mongoose.models.Reservation || mongoose.model('Reservation', reservationSchema)
