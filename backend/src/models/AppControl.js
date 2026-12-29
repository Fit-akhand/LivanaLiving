// One record for the whole app: whether it is on, view only or paused. Changed only on the admin page.
import mongoose from 'mongoose'

export const MODES = ['ON', 'VIEW', 'PAUSED']

const appControlSchema = new mongoose.Schema({
  _id: { type: String, default: 'app' },
  mode: { type: String, enum: MODES, default: 'ON' },
  bookings: { type: Boolean, default: true },
  onlinePayments: { type: Boolean, default: true },
  history: [{
    _id: false,
    what: { type: String, enum: ['mode', 'bookings', 'onlinePayments'] },
    from: mongoose.Schema.Types.Mixed,
    to: mongoose.Schema.Types.Mixed,
    reason: { type: String, maxlength: 300, default: null },
    byName: String,
    at: Date,
  }],
}, { timestamps: true })

export default mongoose.model('AppControl', appControlSchema)
