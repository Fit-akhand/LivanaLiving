import { Link } from 'react-router-dom'
import { ChevronRight } from 'lucide-react'
import {
  EmptyState,
  ErrorState,
  StatusBadge,
  TableSkeleton,
} from '../ui'
import { cx } from '../../utils/format'
import { asArray } from '../../utils/collections'

export function DataTable({
  columns,
  rows,
  loading,
  error,
  onRetry,
  emptyTitle,
  emptyDescription,
  emptyAction,
  rowTo,
  onRowClick,
}) {
  const safeRows = asArray(rows)
  const safeColumns = asArray(columns)

  if (loading) return <TableSkeleton />

  if (error) {
    return (
      <ErrorState
        message={error.message || String(error)}
        onRetry={onRetry}
      />
    )
  }

  if (!safeRows.length) {
    return (
      <EmptyState
        title={emptyTitle}
        description={emptyDescription}
        action={emptyAction}
      />
    )
  }

  return (
    <>
      {/* Desktop */}
      <div className="hidden overflow-hidden rounded-xl border border-line/80 bg-card shadow-[0_1px_2px_rgba(18,26,47,.03)] md:block">
        <div className="overflow-x-auto">
          <table className="min-w-full text-left text-sm">
            <thead className="bg-ink-50/70">
              <tr>
                {safeColumns.map((col) => (
                  <th
                    key={col.key}
                    className="whitespace-nowrap border-b border-line px-4 py-3.5 text-[10px] font-bold uppercase tracking-[0.12em] text-ink-400"
                  >
                    {col.header}
                  </th>
                ))}
              </tr>
            </thead>

            <tbody>
              {safeRows.map((row) => {
                const id = row._id || row.id

                const cells = safeColumns.map((col) => (
                  <td
                    key={col.key}
                    className="px-4 py-3.5 align-middle text-ink-800"
                  >
                    {col.render
                      ? col.render(row)
                      : row[col.key]}
                  </td>
                ))

                const className = cx(
                  'border-b border-line/70 last:border-b-0',
                  'transition-colors duration-150',
                  'hover:bg-ink-50/60',
                  onRowClick && 'cursor-pointer'
                )

                if (rowTo) {
                  return (
                    <tr key={id} className={className}>
                      <td
                        colSpan={safeColumns.length}
                        className="p-0"
                      >
                        <Link
                          to={rowTo(row)}
                          className="grid focus-visible:bg-ink-50"
                          style={{
                            gridTemplateColumns: `repeat(${safeColumns.length}, minmax(0, 1fr))`,
                          }}
                        >
                          {safeColumns.map((col) => (
                            <span
                              key={col.key}
                              className="px-4 py-3.5"
                            >
                              {col.render
                                ? col.render(row)
                                : row[col.key]}
                            </span>
                          ))}
                        </Link>
                      </td>
                    </tr>
                  )
                }

                return (
                  <tr
                    key={id}
                    className={className}
                    onClick={() => onRowClick?.(row)}
                  >
                    {cells}
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Mobile: two tiers. The first column is the title with a chevron; the rest are small labelled facts in two
          columns, and a column without a heading (buttons) goes along the bottom. */}
      <div className="grid gap-3 md:hidden">
        {safeRows.map((row) => {
          const id = row._id || row.id
          const [primary, ...rest] = safeColumns
          const facts = rest.filter((col) => col.header).slice(0, 6)
          const actions = rest.filter((col) => !col.header)
          const value = (col) => (col.render ? col.render(row) : row[col.key])
          const opens = Boolean(rowTo || onRowClick)

          const content = (
            <div
              className={cx(
                'rounded-2xl border border-line/80 bg-card p-4',
                'shadow-[var(--ll-shadow)]',
                'transition-all duration-200',
                opens && 'active:scale-[0.99] hover:border-ink-200'
              )}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 break-words text-[15px] font-semibold text-ink-950">{primary ? value(primary) : null}</div>
                {opens ? <ChevronRight size={18} className="mt-0.5 shrink-0 text-ink-400" aria-hidden="true" /> : null}
              </div>
              {facts.length ? (
                <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3 border-t border-line/70 pt-3">
                  {facts.map((col) => (
                    <div key={col.key} className="min-w-0">
                      <dt className="text-[10px] font-bold uppercase tracking-[0.12em] text-ink-500">{col.header}</dt>
                      <dd className="mt-0.5 break-words text-sm font-medium tabular text-ink-900">{value(col)}</dd>
                    </div>
                  ))}
                </dl>
              ) : null}
              {actions.length ? <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-line/70 pt-3">{actions.map((col) => <span key={col.key}>{value(col)}</span>)}</div> : null}
            </div>
          )

          if (rowTo) return <Link key={id} to={rowTo(row)}>{content}</Link>
          if (onRowClick) return <button key={id} type="button" className="w-full text-left" onClick={() => onRowClick(row)}>{content}</button>
          return <div key={id}>{content}</div>
        })}
      </div>
    </>
  )
}

export { StatusBadge }