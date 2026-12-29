// Words shared by the employee, advance and salary screens.
import { formatINR } from './format'

export const ID_TYPES = { AADHAAR: 'Aadhaar', PAN: 'PAN', VOTER_ID: 'Voter ID', DRIVING_LICENCE: 'Driving licence', PASSPORT: 'Passport', OTHER: 'Other' }
export const DOCUMENT_KINDS = { AADHAAR_FRONT: 'Aadhaar front', AADHAAR_BACK: 'Aadhaar back', PAN: 'PAN card', POLICE_VERIFICATION: 'Police verification', OTHER: 'Other' }
export const PAY_METHODS = [['CASH', 'Cash'], ['UPI', 'UPI'], ['BANK_TRANSFER', 'Bank transfer'], ['OTHER', 'Other']]

export const roleOf = (e) => (e.isManager ? 'Manager' : e.designation)
export const payLabel = (e) => (e.salary == null ? 'Not confirmed' : `${formatINR(e.salary)} / ${e.payType === 'DAILY' ? 'day' : 'month'}`)
export const placesOf = (e) => [e.property, ...(e.worksAt || [])].map((p) => p?.name).filter(Boolean).join(', ')
