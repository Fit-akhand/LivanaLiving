import { formatINR } from '../../utils/format'

// Under a rent or deposit box: what is listed, and whether the amount typed differs from it.
export function ListedPrice({ listed, value, onUse, kind = 'price' }) {
  if (listed === undefined) return null
  if (listed === null) return <p className="mt-1 text-xs text-ink-600">{kind === 'price' ? 'No price is listed (“Ask for price”). Type the agreed rent.' : 'No deposit is listed. Type the agreed deposit.'}</p>
  const differs = value !== '' && Number(value) !== listed
  if (!differs) return <p className="mt-1 text-xs text-ink-600">Listed: {formatINR(listed)}</p>
  return (
    <p className="mt-1 text-xs text-warning" role="status">
      Listed: {formatINR(listed)}. Your change will be recorded.{' '}
      {onUse ? <button type="button" className="font-semibold underline underline-offset-2" onClick={() => onUse(listed)}>Use listed amount</button> : null}
    </p>
  )
}
