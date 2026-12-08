import { Field, Input } from '../ui'
import { formatDate } from '../../utils/format'
import { addMonthsToDay, agreementEndDay } from '../../utils/agreement'
import { plusDays } from '../../utils/dates'
import { DateInput } from '../ui/DateInput'

// Agreement length, lock-in and the move-out date that follows from them. `value.moveOutDate` is empty while
// the date is worked out automatically, and holds a day only when someone set it by hand. The lock-in follows
// the agreement length until someone types a different one (`value.lockInTyped`).
export function AgreementTerms({ moveInDate, value, onChange }) {
  const auto = agreementEndDay(moveInDate, value.agreementMonths)
  const moveOut = value.moveOutDate || auto
  const setLength = (e) => onChange({ ...value, agreementMonths: e.target.value, moveOutDate: '', ...(value.lockInTyped ? {} : { lockInMonths: e.target.value }) })
  const setLockIn = (e) => onChange({ ...value, lockInMonths: e.target.value, lockInTyped: e.target.value !== String(value.agreementMonths) })
  const lockInEnds = moveInDate && Number(value.lockInMonths) > 0 ? plusDays(addMonthsToDay(moveInDate, Number(value.lockInMonths)), -1) : ''
  const tooLong = Number(value.lockInMonths) > Number(value.agreementMonths)

  return (
    <div className="grid gap-3">
      <div className="grid items-start gap-3 sm:grid-cols-3">
        <Field label="Agreement length (months)" required><Input type="number" min="1" max="60" value={value.agreementMonths} onChange={setLength} required /></Field>
        <Field label="Lock-in period (months)" required hint={value.lockInTyped ? undefined : 'Same as the agreement'} error={tooLong ? 'Cannot be longer than the agreement.' : undefined}><Input type="number" min="0" max="60" value={value.lockInMonths} onChange={setLockIn} required /></Field>
        <Field label="Expected move-out date" required hint={value.moveOutDate && value.moveOutDate !== auto ? undefined : 'Worked out automatically'}>
          <DateInput min={moveInDate ? plusDays(moveInDate, 1) : undefined} value={moveOut} onChange={(e) => onChange({ ...value, moveOutDate: e.target.value === auto ? '' : e.target.value })} required />
        </Field>
      </div>
      {value.moveOutDate && value.moveOutDate !== auto ? <p className="text-xs text-ink-600">You set this date. <button type="button" className="text-brand hover:underline" onClick={() => onChange({ ...value, moveOutDate: '' })}>Use the automatic date ({formatDate(auto)})</button></p> : null}
      {moveOut ? <p className="text-xs text-ink-500">{lockInEnds ? `Lock-in until ${formatDate(lockInEnds)}. ` : ''}The agreement ends {formatDate(moveOut)}; the resident is reminded one month before.</p> : null}
    </div>
  )
}

export const termsBody = (value) => ({
  agreementMonths: Number(value.agreementMonths),
  lockInMonths: Number(value.lockInMonths),
  expectedMoveOutDate: value.moveOutDate || null,
})

// The terms as a booking holds them: a stored date that differs from the automatic one was set by hand.
export const termsFrom = (booking, moveInDate, toDay) => {
  const agreementMonths = booking?.agreementMonths ?? 11
  const stored = booking?.expectedMoveOutDate ? toDay(booking.expectedMoveOutDate) : ''
  const lockInMonths = booking?.lockInMonths ?? agreementMonths
  return { agreementMonths, lockInMonths, lockInTyped: lockInMonths !== agreementMonths, moveOutDate: stored && stored !== agreementEndDay(moveInDate, agreementMonths) ? stored : '' }
}
