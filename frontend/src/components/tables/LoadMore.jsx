import { Button } from '../ui'

export function LoadMore({ query, shown, total }) {
  if (!shown) return null
  return (
    <div className="mt-4 grid justify-items-center gap-2 text-center">
      <p className="text-sm text-ink-600">Showing {shown.toLocaleString('en-IN')} of {total.toLocaleString('en-IN')}</p>
      {query.isFetchNextPageError ? <p className="text-sm text-danger">Could not load more. Try again.</p> : null}
      {query.hasNextPage ? <Button variant="secondary" className="min-h-11" loading={query.isFetchingNextPage} onClick={() => query.fetchNextPage()}>Load more</Button> : null}
    </div>
  )
}

// A row of sums over everything that matches the filters.
export function Totals({ items }) {
  return (
    <dl className="mb-4 grid grid-cols-3 divide-x divide-line rounded-2xl border border-line bg-card py-3">
      {items.map(([label, value]) => (
        <div key={label} className="min-w-0 px-3">
          <dt className="text-xs text-ink-600">{label}</dt>
          <dd className="tabular truncate text-[15px] font-semibold text-ink-950 sm:text-lg">{value}</dd>
        </div>
      ))}
    </dl>
  )
}
