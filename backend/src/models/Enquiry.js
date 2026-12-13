import mongoose from 'mongoose'

export const ENQUIRY_STATUSES = ['NEW', 'CONTACTED', 'VISIT_SCHEDULED', 'VISITED', 'BOOKED', 'CONVERTED', 'LOST']
// Still being followed up. Booked people are handled in the Bookings section.
export const OPEN_ENQUIRY_STATUSES = ['NEW', 'CONTACTED', 'VISIT_SCHEDULED', 'VISITED']
// What happened at a visit. PLANNED and NO_SHOW mean the person has not seen the room.
export const VISIT_OUTCOMES = ['PLANNED', 'LIKED', 'THINKING', 'NOT_LIKED', 'NO_SHOW']
export const SEEN_OUTCOMES = ['LIKED', 'THINKING', 'NOT_LIKED']
export const ENQUIRY_SOURCES = ['WEBSITE', 'WALK_IN', 'PHONE', 'WHATSAPP', 'REFERRAL', 'OTHER']

// Who sent this person to you, and the reward for it. `tenant` is set when it was one of your residents.
const referralSchema = new mongoose.Schema(
  {
    tenant: { type: mongoose.Schema.Types.ObjectId, ref: 'Tenant', default: null },
    name: { type: String, required: true, trim: true, maxlength: 100 },
    phone: { type: String, required: true, trim: true, maxlength: 20 },
    reward: { type: Number, min: 0, default: 0 },
    // How much of the reward has been given, either off rent or paid out.
    applied: { type: Number, min: 0, default: 0 },
    history: [
      {
        amount: { type: Number, required: true },
        kind: { type: String, enum: ['RENT_CREDIT', 'PAID_OUT'], required: true },
        due: { type: mongoose.Schema.Types.ObjectId, ref: 'RentDue', default: null },
        billingMonth: { type: String, default: null },
        method: { type: String, default: null },
        expense: { type: mongoose.Schema.Types.ObjectId, ref: 'Expense', default: null },
        by: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
        byName: { type: String, default: null },
        at: { type: Date, default: Date.now },
      },
    ],
  },
  { _id: false }
)

// Someone asking about a bed: from the public vacancy page or added by hand after a call or visit.
const enquirySchema = new mongoose.Schema(
  {
    organization: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
    property: { type: mongoose.Schema.Types.ObjectId, ref: 'Property', required: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 100 },
    phone: { type: String, required: true, trim: true, maxlength: 20 },
    email: { type: String, trim: true, lowercase: true, maxlength: 120, default: null },
    gender: { type: String, enum: ['MALE', 'FEMALE', 'OTHER', null], default: null },
    sharing: { type: String, enum: ['SINGLE', 'DOUBLE', 'TRIPLE', 'DORMITORY', 'ANY', null], default: null },
    moveInDate: { type: Date, default: null },
    message: { type: String, trim: true, maxlength: 1000, default: '' },
    source: { type: String, enum: ENQUIRY_SOURCES, default: 'WEBSITE' },
    referral: { type: referralSchema, default: null },
    status: { type: String, enum: ENQUIRY_STATUSES, default: 'NEW', index: true },
    followUpOn: { type: Date, default: null },
    visitOn: { type: Date, default: null },
    lostReason: { type: String, trim: true, maxlength: 200, default: null },
    notes: [
      {
        text: { type: String, trim: true, maxlength: 1000, required: true },
        by: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
        byName: { type: String, default: null },
        at: { type: Date, default: Date.now },
      },
    ],
    // Rooms shown to this person: which one, what they thought and who showed it.
    visits: [
      {
        on: { type: Date, required: true },
        property: { type: mongoose.Schema.Types.ObjectId, ref: 'Property', default: null },
        room: { type: mongoose.Schema.Types.ObjectId, ref: 'Room', default: null },
        bed: { type: mongoose.Schema.Types.ObjectId, ref: 'Bed', default: null },
        // Kept as text so the history stays readable if a room is renamed or removed.
        roomNumber: { type: String, default: null },
        bedNumber: { type: String, default: null },
        outcome: { type: String, enum: VISIT_OUTCOMES, default: 'PLANNED' },
        note: { type: String, trim: true, maxlength: 500, default: '' },
        by: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
        byName: { type: String, default: null },
        at: { type: Date, default: Date.now },
      },
    ],
    booking: { type: mongoose.Schema.Types.ObjectId, ref: 'Booking', default: null },
    tenant: { type: mongoose.Schema.Types.ObjectId, ref: 'Tenant', default: null },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    // Set when the team removes the enquiry. A removed enquiry is kept in the database but left out everywhere.
    deletedAt: { type: Date, default: null },
    deletedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true }
)

// Every read and update skips removed enquiries: lists, counts, the dashboard, reports, duplicate checks, booking
// lookups and referrals. Pass the query option { withDeleted: true } to reach one on purpose.
const QUERY_HOOKS = ['find', 'findOne', 'countDocuments', 'findOneAndUpdate', 'updateOne', 'updateMany', 'distinct']
enquirySchema.pre(QUERY_HOOKS, function skipRemoved() {
  if (this.getOptions().withDeleted) return
  if (!Object.prototype.hasOwnProperty.call(this.getFilter(), 'deletedAt')) this.where({ deletedAt: null })
})
enquirySchema.pre('aggregate', function skipRemovedInAggregate() {
  if (this.options?.withDeleted) return
  this.pipeline().unshift({ $match: { deletedAt: null } })
})

enquirySchema.index({ organization: 1, status: 1, createdAt: -1 })

export default mongoose.models.Enquiry || mongoose.model('Enquiry', enquirySchema)
