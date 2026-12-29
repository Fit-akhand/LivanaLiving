import mongoose from 'mongoose'

const { ObjectId } = mongoose.Schema.Types

// Someone who checks the accounts of some properties. The sign-in itself (User) is made when they open their
// private link and choose a password.
const accountantSchema = new mongoose.Schema(
  {
    organization: { type: ObjectId, ref: 'Organization', required: true, index: true },
    user: { type: ObjectId, ref: 'User', default: null, index: true },
    name: { type: String, required: true, trim: true, maxlength: 100 },
    phone: { type: String, required: true, trim: true },
    email: { type: String, trim: true, lowercase: true, default: null },
    properties: [{ type: ObjectId, ref: 'Property' }],
    // Only a fingerprint of the private link is kept. It is cleared the moment the link is used.
    linkHash: { type: String, default: null, index: true },
    linkExpiresAt: { type: Date, default: null },
    addedBy: { type: ObjectId, ref: 'User', required: true },
  },
  { timestamps: true }
)

export default mongoose.models.Accountant || mongoose.model('Accountant', accountantSchema)
