import mongoose from 'mongoose'

// Price per bed per month, security deposit and facilities. Empty means the owner has not given it.
// On a room, an empty value means "the same as the property".
const offerSchema = new mongoose.Schema(
  {
    monthlyPrice: { type: Number, min: 0, default: null },
    deposit: { type: Number, min: 0, default: null },
    facilities: { type: [{ type: String, trim: true, maxlength: 40 }], default: [] },
  },
  { _id: false }
)

export default offerSchema
