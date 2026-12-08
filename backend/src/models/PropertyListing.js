import mongoose from 'mongoose'

export const ROOM_TYPES = ['SINGLE', 'DOUBLE', 'TRIPLE', 'DORMITORY']

// How one property appears on the public vacancy page. Nothing is public until `published` is true.
const propertyListingSchema = new mongoose.Schema(
  {
    organization: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
    property: { type: mongoose.Schema.Types.ObjectId, ref: 'Property', required: true, unique: true },
    published: { type: Boolean, default: false },
    slug: { type: String, trim: true, lowercase: true, maxlength: 60, required: true },
    audience: { type: String, enum: ['BOYS', 'GIRLS', 'ANY'], default: 'ANY' },
    headline: { type: String, trim: true, maxlength: 120, default: '' },
    description: { type: String, trim: true, maxlength: 2000, default: '' },
    amenities: { type: [{ type: String, trim: true, maxlength: 40 }], default: [] },
    contactPhone: { type: String, trim: true, maxlength: 20, default: '' },
    showFoodMenu: { type: Boolean, default: true },
    // "Reserve online": off until the owner switches it on and sets the token amount. Never assumed.
    reserveEnabled: { type: Boolean, default: false },
    reserveAmount: { type: Number, min: 0, default: null },
    // The owner's own words on refunds and rules, shown before payment.
    reserveTerms: { type: String, trim: true, maxlength: 600, default: '' },
    mapUrl: { type: String, trim: true, maxlength: 500, default: '' },
  },
  { timestamps: true }
)

propertyListingSchema.index({ organization: 1, slug: 1 }, { unique: true })

export default mongoose.models.PropertyListing || mongoose.model('PropertyListing', propertyListingSchema)
