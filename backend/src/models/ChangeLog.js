import mongoose from 'mongoose'

const { ObjectId, Mixed } = mongoose.Schema.Types

// Who changed what, and when. Rows are only ever added, never edited or removed.
const changeLogSchema = new mongoose.Schema(
  {
    organization: { type: ObjectId, ref: 'Organization', required: true },
    property: { type: ObjectId, ref: 'Property', default: null },
    // PRICE: listed prices. PAYMENT_DETAILS: where residents pay (never the values themselves). ACCESS: maintenance access.
    area: { type: String, enum: ['TENANT', 'ROOM', 'RENT', 'SECURITY', 'PRICE', 'PAYMENT_DETAILS', 'ACCESS', 'SALARY', 'OTHER'], required: true },
    room: { type: String, default: null, maxlength: 50 },
    action: { type: String, required: true, maxlength: 200 },
    subject: { type: String, default: null, maxlength: 200 },
    fields: { type: [{ _id: false, field: String, from: Mixed, to: Mixed }], default: [] },
    by: { type: ObjectId, ref: 'User', required: true },
    byName: { type: String, default: '' },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
)

changeLogSchema.index({ organization: 1, createdAt: -1 })
changeLogSchema.index({ organization: 1, area: 1, createdAt: -1 })

export default mongoose.models.ChangeLog || mongoose.model('ChangeLog', changeLogSchema)
