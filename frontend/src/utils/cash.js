// Words for money that came in and went out, shared by Cash and End of day.
import { monthLabel } from './dates'
import { categoryLabel } from './expenses'

const KINDS = {
  RENT: 'Rent', SECURITY: 'Security', ADVANCE: 'Advance rent', BOOKING: 'Booking money', HANDOVER: 'Given to the owner',
  SECURITY_BACK: 'Security given back', ADVANCE_BACK: 'Advance given back', BOOKING_BACK: 'Booking money given back',
}
export const kindLabel = (row) => (row.kind === 'EXPENSE' ? categoryLabel(row) : KINDS[row.kind] || row.kind)
export const rowNote = (row) => (row.kind === 'RENT' && row.note ? monthLabel(row.note) : row.note)
