import { Card } from '../ui'
import { depositText, priceText } from '../../utils/pricing'
import { formatINR } from '../../utils/format'
import { FacilityChips } from './FacilityChips'

// What a resident pays and gets. Their own agreed rent and deposit come first; without those, the listed
// price of the room is shown.
export function ResidentOffer({ rent, deposit, offer, className }) {
  const monthly = rent?.monthly ?? null
  return (
    <Card className={`grid content-start gap-4 p-5 ${className || ''}`}>
      <h2 className="text-xl font-semibold text-ink-950">Price and facilities</h2>
      <dl className="grid gap-3 sm:grid-cols-2">
        <div className="rounded-xl bg-brand-soft p-3.5">
          <dt className="text-xs font-semibold uppercase tracking-wide text-ink-600">{monthly !== null ? 'Your monthly rent' : 'Price'}</dt>
          <dd className="tabular mt-1 text-lg font-bold text-ink-950">{monthly !== null ? `${formatINR(monthly)} / month` : priceText(offer?.monthlyPrice)}</dd>
        </div>
        <div className="rounded-xl bg-ink-50 p-3.5">
          <dt className="text-xs font-semibold uppercase tracking-wide text-ink-600">Security deposit</dt>
          <dd className="tabular mt-1 text-lg font-bold text-ink-950">{depositText(deposit ?? offer?.deposit)}</dd>
        </div>
      </dl>
      <div>
        <p className="mb-2 text-sm font-semibold text-ink-800">Facilities</p>
        <FacilityChips items={offer?.facilities} empty="Facilities have not been listed yet. Ask the management." />
      </div>
    </Card>
  )
}
