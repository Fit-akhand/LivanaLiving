import mongoose from 'mongoose'

// Where an optional payment photo is stored. Models keep it out of ordinary answers (select: false) and
// say only whether there is one.
const proofSchema = new mongoose.Schema(
  {
    storage: { type: String, enum: ['cloudinary', 'database'], required: true },
    publicId: { type: String, default: null },
    resourceType: { type: String, default: null },
    format: { type: String, default: null },
    fileId: { type: mongoose.Schema.Types.ObjectId, ref: 'StoredFile', default: null },
    mimeType: { type: String, default: null },
    bytes: { type: Number, default: 0 },
    uploadedAt: { type: Date, default: Date.now },
  },
  { _id: false }
)

export default proofSchema
