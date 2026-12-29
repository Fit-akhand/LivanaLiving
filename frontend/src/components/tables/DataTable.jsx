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
        description={emptyDescription || 'Nothing to show yet. It will appear here once something is added.'}
        action={emptyAction}
      />
    )
  }

  return (
    <>
      {/* Desktop */}
      <div className="hidden overflow-hidden rounded-2xl border border-line bg-card shadow-[var(--ll-shadow)] md:block">
        <div className="overflow-x-auto">
          <table className="min-w-full text-left text-sm">
            <thead className="bg-ink-50/75">
              <tr>
                {safeColumns.map((col) => (
                  <th
                    key={col.key}
                    className="whitespace-nowrap border-b border-line px-4 py-3.5 text-[10.5px] font-bold uppercase tracking-[0.13em] text-ink-500"
                  >
                    {col.header}
                  </th>
                ))}
              </tr>
            </thead>

            <tbody>
              {safeRows.map((row) => {
                const id = row._id || row.id
                const href = rowTo ? rowTo(row) : null

                const className = cx(
                  'border-b border-line/70 last:border-b-0',
                  'transition-colors duration-150',
                  'hover:bg-ink-50/65',
                  (onRowClick || href) && 'cursor-pointer'
                )

                if (href) {
                  return (
                    <tr key={id} className={className}>
                      {safeColumns.map((col, colIndex) => {
                        const cellValue = col.render ? col.render(row) : row[col.key]
                        if (!col.header) {
                          return (
                            <td key={col.key} className="px-4 py-3.5 align-middle text-ink-800">
                              {cellValue}
                            </td>
                          )
                        }
                        return (
                          <td key={col.key} className="p-0 align-middle text-ink-800">
                            <Link
                              to={href}
                              tabIndex={colIndex === 0 ? 0 : -1}
                              className="block px-4 py-3.5 focus-visible:bg-brand-soft/40 focus-visible:outline-none"
                            >
                              {cellValue}
                            </Link>
                          </td>
                        )
                      })}
                    </tr>
                  )
                }

                return (
                  <tr
                    key={id}
                    className={className}
                    onClick={() => onRowClick?.(row)}
                  >
                    {safeColumns.map((col) => (
                      <td
                        key={col.key}
                        className="px-4 py-3.5 align-middle text-ink-800"
                      >
                        {col.render ? col.render(row) : row[col.key]}
                      </td>
                    ))}
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Mobile: stacked cards. Primary column + promoted status badge at the top, structured 2-col fact grid in the
          middle, and action buttons cleanly separated along the bottom. */}
      <div className="grid gap-3 md:hidden">
        {safeRows.map((row) => {
          const id = row._id || row.id
          const [primary, ...rest] = safeColumns
          const isStatusCol = (col) =>
            col.key === 'status' || String(col.header || '').trim().toLowerCase() === 'status'
          const statusCol = rest.find(isStatusCol)
          const facts = rest.filter((col) => col.header && col !== statusCol)
          const actions = rest.filter((col) => !col.header)
          const value = (col) => (col.render ? col.render(row) : row[col.key])
          const href = rowTo ? rowTo(row) : null
          const opens = Boolean(href || onRowClick)

          const mainBody = (
            <>
              <div className="flex items-start justify-between gap-2.5">
                <div className="min-w-0 flex-1 break-words text-[15px] font-semibold leading-snug text-ink-950">
                  {primary ? value(primary) : null}
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  {statusCol && !actions.length ? <span className="shrink-0">{value(statusCol)}</span> : null}
                  {opens ? <ChevronRight size={17} className="mt-0.5 shrink-0 text-ink-400" aria-hidden="true" /> : null}
                </div>
              </div>
              {facts.length ? (
                <dl className="mt-3 grid grid-cols-2 gap-x-3.5 gap-y-2.5 rounded-xl bg-ink-50/60 p-3">
                  {facts.map((col) => (
                    <div key={col.key} className="min-w-0">
                      <dt className="text-[10px] font-bold uppercase tracking-[0.12em] text-ink-500">{col.header}</dt>
                      <dd className="mt-0.5 break-words text-[13px] font-medium tabular text-ink-900">{value(col)}</dd>
                    </div>
                  ))}
                </dl>
              ) : null}
            </>
          )

          // The state on the left, the buttons on the right.
          const foot = actions.length ? (
            <div className="mt-3 flex items-center justify-between gap-3 border-t border-line/70 pt-3">
              <div className="min-w-0">{statusCol ? value(statusCol) : null}</div>
              <div className="flex flex-wrap items-center justify-end gap-2">
                {actions.map((col) => <span key={col.key}>{value(col)}</span>)}
              </div>
            </div>
          ) : null

          const cardClass = cx(
            'rounded-2xl border border-line bg-card p-4',
            'shadow-[var(--ll-shadow)]',
            'transition-all duration-200',
            opens && 'pressable hover:border-brand/35'
          )

          if (href && actions.length) {
            return (
              <div key={id} className={cardClass}>
                <Link to={href} className="block">{mainBody}</Link>
                {foot}
              </div>
            )
          }

          if (href) {
            return (
              <Link key={id} to={href} className={cx('block', cardClass)}>
                {mainBody}
              </Link>
            )
          }

          if (onRowClick && !actions.length) {
            return (
              <button key={id} type="button" className={cx('w-full text-left', cardClass)} onClick={() => onRowClick(row)}>
                {mainBody}
              </button>
            )
          }

          return (
            <div key={id} className={cardClass}>
              {onRowClick ? (
                <button type="button" className="w-full text-left" onClick={() => onRowClick(row)}>
                  {mainBody}
                </button>
              ) : mainBody}
              {foot}
            </div>
          )
        })}
      </div>
    </>
  )
}

export { StatusBadge }