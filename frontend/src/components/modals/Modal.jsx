import { useEffect } from 'react'
import { createPortal } from 'react-dom'
import { cx } from '../../utils/format'
import { useSheetBack } from '../../utils/sheetBack'
import { Button } from '../ui'

export function Modal({ open, title, children, onClose, footer, wide }) {
  useSheetBack(open, onClose)
  useEffect(() => {
    if (!open) return undefined

    const onKey = (e) => {
      if (e.key === 'Escape') onClose?.()
    }

    const html = document.documentElement
    const body = document.body
    const prevHtmlOverflow = html.style.overflow
    const prevBodyOverflow = body.style.overflow
    const prevOverscroll = html.style.overscrollBehavior

    window.addEventListener('keydown', onKey)
    html.style.overflow = 'hidden'
    html.style.overscrollBehavior = 'none'
    body.style.overflow = 'hidden'

    return () => {
      window.removeEventListener('keydown', onKey)
      html.style.overflow = prevHtmlOverflow
      html.style.overscrollBehavior = prevOverscroll
      body.style.overflow = prevBodyOverflow
    }
  }, [open, onClose])

  if (!open) return null

  // Drawn on the page body: inside a glass card the dialog would be boxed into the card.
  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-end justify-center overscroll-none sm:items-center sm:p-6"
      role="dialog"
      aria-modal="true"
    >
      <button
        type="button"
        className="backdrop-in absolute inset-0 touch-none bg-navy-950/50 backdrop-blur-[2px] transition-opacity"
        aria-label="Close dialog"
        onClick={onClose}
      />

      <div
        className={cx(
          'sheet-up relative z-10 flex max-h-[88dvh] w-full flex-col overflow-hidden pb-[env(safe-area-inset-bottom)]',
          'border border-line bg-paper glass-strong',
          'rounded-t-[24px] shadow-[0_20px_60px_rgba(11,16,32,0.24)]',
          'sm:max-h-[90vh] sm:rounded-[22px]',
          wide ? 'sm:max-w-2xl' : 'sm:max-w-lg'
        )}
      >
        {/* The drag handle that tells a phone user this is a fixed bottom sheet. */}
        <div className="flex shrink-0 touch-none justify-center pt-2.5 sm:hidden" aria-hidden="true">
          <span className="h-1.5 w-10 rounded-full bg-ink-300" />
        </div>

        <div className="flex shrink-0 items-start justify-between gap-4 border-b border-line px-5 py-3 sm:px-6 sm:py-4">
          <div className="min-w-0">
            <h2 className="font-display text-2xl font-semibold tracking-[-0.025em] text-ink-950">
              {title}
            </h2>
          </div>

          <button
            type="button"
            className="grid h-11 w-11 shrink-0 place-items-center rounded-full border border-line bg-ink-50 text-lg leading-none text-ink-400 transition-all hover:border-ink-200 hover:bg-card hover:text-ink-950 active:scale-90 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand/10"
            onClick={onClose}
            aria-label="Close"
          >
            ×
          </button>
        </div>

        <div className="sheet-body min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-5 sm:px-6 sm:py-6">
          {children}
        </div>

        {/* The buttons stay in reach while the form scrolls. */}
        {footer ? (
          <div className="flex shrink-0 flex-wrap justify-end gap-2 border-t border-line px-5 py-3 max-sm:[&>button]:flex-1 sm:px-6">
            {footer}
          </div>
        ) : null}
      </div>
    </div>,
    document.body
  )
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  danger,
  loading,
  onConfirm,
  onClose,
}) {
  return (
    <Modal
      open={open}
      title={title}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {cancelLabel}
          </Button>
          <Button
            variant={danger ? 'danger' : 'primary'}
            loading={loading}
            onClick={onConfirm}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="text-sm leading-6 text-ink-600">{description}</div>
    </Modal>
  )
}
