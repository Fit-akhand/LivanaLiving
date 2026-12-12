import mongoose from 'mongoose'

const { ObjectId, Mixed } = mongoose.Schema.Types

// A record of every change the owner makes to prices, and of rent changed for residents because of one.
// Rows are only ever added.
const priceChangeSchema = new mongoose.Schema(
  {
    organization: { type: ObjectId, ref: 'Organization', required: true },
    property: { type: ObjectId, ref: 'Property', required: true },
    room: { type: ObjectId, ref: 'Room', default: null },
    roomNumber: { type: String, default: null },
    kind: { type: String, enum: ['PROPERTY', 'ROOM', 'RESIDENT_RENT', 'DUE_ADJUSTMENT', 'TENANT', 'RENT'], required: true },
    tenant: { type: ObjectId, ref: 'Tenant', default: null },
    tenantName: { type: String, default: null },
    before: { type: Mixed, required: true },
    after: { type: Mixed, required: true },
    changedBy: { type: ObjectId, ref: 'User', required: true },
    changedByName: { type: String, default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false }, minimize: false }
)

priceChangeSchema.index({ organization: 1, property: 1, createdAt: -1 })

export default mongoose.models.PriceChange || mongoose.model('PriceChange', priceChangeSchema)
