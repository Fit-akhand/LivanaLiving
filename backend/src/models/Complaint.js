import mongoose from 'mongoose'
import proofSchema from './proofSchema.js'

// Everything that happened on a complaint, oldest first: what was said, photos, and every change.
const eventSchema = new mongoose.Schema({
  kind: { type: String, enum: ['CREATED', 'MESSAGE', 'STATUS', 'ASSIGNED', 'CHANGED', 'FIXED_YES', 'FIXED_NO'], required: true },
  text: { type: String, trim: true, maxlength: 1000, default: null },
  photo: { type: proofSchema, default: undefined },
  by: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  byName: { type: String, default: null },
  byResident: { type: Boolean, default: false },
  at: { type: Date, default: Date.now },
})

const complaintSchema = new mongoose.Schema(
  {
    organization: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Organization',
      required: true,
      index: true,
    },

    property: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Property',
      required: true,
      index: true,
    },

    // Empty for a complaint about the building.
    tenant: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Tenant',
      default: null,
      index: true,
    },

    room: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Room',
      default: null,
      index: true,
    },

    bed: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Bed',
      default: null,
      index: true,
    },

    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: 150,
    },

    description: {
      type: String,
      required: true,
      trim: true,
      maxlength: 2000,
    },

    category: {
      type: String,
      enum: [
        'ELECTRICAL',
        'PLUMBING',
        'CLEANING',
        'FURNITURE',
        'AC',
        'WIFI',
        'SECURITY',
        'MAINTENANCE',
        'OTHER',
      ],
      required: true,
      index: true,
    },

    priority: {
      type: String,
      enum: [
        'LOW',
        'MEDIUM',
        'HIGH',
        'URGENT',
      ],
      default: 'MEDIUM',
      index: true,
    },

    status: {
      type: String,
      enum: [
        'OPEN',
        'ASSIGNED',
        'IN_PROGRESS',
        'RESOLVED',
        'CLOSED',
        'CANCELLED',
      ],
      default: 'OPEN',
      index: true,
    },

    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },

    assignedTo: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },

    resolvedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },

    resolvedAt: {
      type: Date,
      default: null,
    },

    resolutionNotes: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: null,
    },

    // When the time to fix began: set again when the resident says it is not fixed. Empty means createdAt.
    clockFrom: { type: Date, default: null },
    reopened: { type: Number, default: 0 },
    closedAt: { type: Date, default: null },
    // Left out of lists; read only for one complaint.
    events: { type: [eventSchema], default: undefined, select: false },
  },
  {
    timestamps: true,
  }
)

complaintSchema.index({
  organization: 1,
  property: 1,
  status: 1,
})

complaintSchema.index({
  organization: 1,
  tenant: 1,
  status: 1,
})

complaintSchema.index({
  organization: 1,
  property: 1,
  priority: 1,
})

const Complaint = mongoose.model(
  'Complaint',
  complaintSchema
)

export default Complaint