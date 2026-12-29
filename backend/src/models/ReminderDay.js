import mongoose from 'mongoose'

// One row per resident per day a rent reminder went out. The unique index is what keeps it to one a day, whether
// the daily job or a person sends it.
const reminderDaySchema = new mongoose.Schema(
  {
    organization: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', required: true },
    tenant: { type: mongoose.Schema.Types.ObjectId, ref: 'Tenant', required: true },
    day: { type: String, required: true }, // YYYY-MM-DD in India
    by: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null }, // empty for the daily job
  },
  { timestamps: true }
)

reminderDaySchema.index({ tenant: 1, day: 1 }, { unique: true })
// Only today's rows matter.
reminderDaySchema.index({ createdAt: 1 }, { expireAfterSeconds: 7 * 24 * 60 * 60 })

export default mongoose.models.ReminderDay || mongoose.model('ReminderDay', reminderDaySchema)
