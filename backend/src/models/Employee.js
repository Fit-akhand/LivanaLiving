import mongoose from 'mongoose'
import proofSchema from './proofSchema.js'

export const EMPLOYEE_ID_TYPES = ['AADHAAR', 'PAN', 'VOTER_ID', 'DRIVING_LICENCE', 'PASSPORT', 'OTHER']
export const EMPLOYEE_DOCUMENT_KINDS = ['AADHAAR_FRONT', 'AADHAAR_BACK', 'PAN', 'POLICE_VERIFICATION', 'OTHER']

// A person on the payroll (cook, guard, cleaner, warden...). Most of them never log in to the app,
// so this is separate from User/StaffAssignment. `user` can link an employee to an app account.
const employeeSchema = new mongoose.Schema(
  {
    organization: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
    property: { type: mongoose.Schema.Types.ObjectId, ref: 'Property', required: true, index: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    // A manager looks after more places than the one that pays them (`property`).
    isManager: { type: Boolean, default: false },
    worksAt: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Property' }],

    name: { type: String, required: true, trim: true, minlength: 2, maxlength: 100 },
    phone: { type: String, trim: true, default: null },
    designation: { type: String, required: true, trim: true, maxlength: 60 },

    // MONTHLY: `salary` is the monthly amount. DAILY: `salary` is the rate per day worked.
    payType: { type: String, enum: ['MONTHLY', 'DAILY'], default: 'MONTHLY' },
    // Null: not confirmed yet. Payroll leaves the person out until it is.
    salary: { type: Number, default: null, min: 0 },

    // 0 = Sunday ... 6 = Saturday, null = no fixed weekly off.
    weeklyOff: { type: Number, min: 0, max: 6, default: null },

    joinDate: { type: String, required: true }, // YYYY-MM-DD
    leftDate: { type: String, default: null },
    status: { type: String, enum: ['ACTIVE', 'LEFT'], default: 'ACTIVE', index: true },
    // Salary still to pay on the day they were marked as left. What is paid later is counted from expenses.
    owedAtLeaving: { type: Number, default: 0, min: 0 },
    leftMarkedAt: { type: Date, default: null },

    // Personal details, for those who mark attendance or pay salaries.
    address: { type: String, trim: true, maxlength: 300, default: null },
    dateOfBirth: { type: String, default: null }, // YYYY-MM-DD
    familyContact: {
      name: { type: String, trim: true, maxlength: 100, default: null },
      phone: { type: String, trim: true, maxlength: 20, default: null },
      relation: { type: String, trim: true, maxlength: 40, default: null },
    },
    idType: { type: String, enum: [...EMPLOYEE_ID_TYPES, null], default: null },
    // The last four characters only. The full number is never kept.
    idLast4: { type: String, maxlength: 4, default: null },
    notes: { type: String, trim: true, maxlength: 1000, default: null },
    photo: { type: proofSchema, default: null, select: false },
    photoAt: { type: Date, default: null },
    documents: [
      {
        kind: { type: String, enum: EMPLOYEE_DOCUMENT_KINDS, required: true },
        file: { type: proofSchema, required: true, select: false },
        mimeType: { type: String, default: null },
        uploadedAt: { type: Date, default: Date.now },
        uploadedByName: { type: String, default: null },
      },
    ],
  },
  { timestamps: true }
)

// One record for one sign-in.
employeeSchema.index({ user: 1 }, { unique: true, partialFilterExpression: { user: { $type: 'objectId' } } })
employeeSchema.index({ worksAt: 1 })

export default mongoose.model('Employee', employeeSchema)
