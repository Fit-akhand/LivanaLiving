import mongoose from 'mongoose'
import proofSchema from './proofSchema.js'

export const CONDITIONS = ['GOOD', 'WORN', 'DAMAGED', 'MISSING']

// What is in a resident's room when they move in ('IN') and when they leave ('OUT'), with its condition.
const itemSchema = new mongoose.Schema({
  name: { type: String, trim: true, required: true, maxlength: 60 },
  count: { type: Number, min: 0, max: 50, default: 1 },
  condition: { type: String, enum: CONDITIONS, default: 'GOOD' },
  note: { type: String, trim: true, maxlength: 200, default: '' },
  own: { type: Boolean, default: false }, // brought by the resident
  charge: { type: Number, min: 0, default: 0 }, // taken from the security, only when leaving
  photo: { type: proofSchema, default: undefined },
})

const roomListSchema = new mongoose.Schema(
  {
    organization: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
    property: { type: mongoose.Schema.Types.ObjectId, ref: 'Property', required: true },
    tenant: { type: mongoose.Schema.Types.ObjectId, ref: 'Tenant', required: true },
    kind: { type: String, enum: ['IN', 'OUT'], required: true },
    items: { type: [itemSchema], default: [] },
    // DRAFT: only the team sees it. WAITING: with the resident. WRONG: they said something is not right.
    // AGREED: closed for good.
    status: { type: String, enum: ['DRAFT', 'WAITING', 'WRONG', 'AGREED'], default: 'DRAFT' },
    // Goes up with every change, so the resident can only agree to what they saw.
    revision: { type: Number, default: 1 },
    residentNote: { type: String, trim: true, maxlength: 500, default: null },
    answeredAt: { type: Date, default: null },
    answeredVia: { type: String, default: null },
    savedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    savedByName: { type: String, default: null },
  },
  { timestamps: true }
)

roomListSchema.index({ tenant: 1, kind: 1 }, { unique: true })

export default mongoose.models.RoomList || mongoose.model('RoomList', roomListSchema)
