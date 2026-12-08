import mongoose from 'mongoose'

const { ObjectId, Mixed } = mongoose.Schema.Types

// Who changed where money is paid to, and when. Rows are only ever added.
const paymentSettingsChangeSchema = new mongoose.Schema(
  {
    organization: { type: ObjectId, ref: 'Organization', required: true },
    property: { type: ObjectId, ref: 'Property', required: true },
    changedBy: { type: ObjectId, ref: 'User', required: true },
    changedByName: { type: String, default: null },
    changes: {
      type: [{ _id: false, field: String, label: String, from: Mixed, to: Mixed }],
      required: true,
    },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
)

paymentSettingsChangeSchema.index({ organization: 1, property: 1, createdAt: -1 })

export default mongoose.models.PaymentSettingsChange || mongoose.model('PaymentSettingsChange', paymentSettingsChangeSchema)
