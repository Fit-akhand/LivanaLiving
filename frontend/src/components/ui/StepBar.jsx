import { Check } from 'lucide-react'
import { cx } from '../../utils/format'

// Shared step-by-step progress header for mobile-first wizards.
export function StepBar({ steps, current, onStep, hint }) {
  const total = steps.length
  const label = steps[current - 1] || ''
  return (
    <div className="grid gap-2.5">
      <div className="flex items-baseline justify-between gap-2">
        <p className="text-xs font-bold uppercase tracking-[0.14em] text-brand">
          Step {current} of {total} · {label}
        </p>
        {hint ? <span className="text-xs text-ink-500">{hint}</span> : null}
      </div>

      {/* Each part is tall enough for a thumb; a finished step can be opened again. */}
      <div className="flex items-stretch gap-1.5" role="list" aria-label="Steps">
        {steps.map((name, index) => {
          const n = index + 1
          const done = n < current
          const active = n === current
          const canJump = Boolean(onStep) && done
          return (
            <button
              key={name}
              type="button"
              disabled={!canJump}
              onClick={() => onStep(n)}
              aria-current={active ? 'step' : undefined}
              className={cx('flex min-h-11 min-w-0 flex-1 flex-col gap-1.5 pt-1 text-left', !canJump && 'cursor-default')}
            >
              <span className={cx('h-2 w-full rounded-full transition-all duration-300', done ? 'bg-brand' : active ? 'bg-brand shadow-[0_0_8px_rgba(58,98,216,.4)]' : 'bg-line')} />
              <span className={cx('flex items-start gap-1 text-[11px] font-semibold leading-tight', active ? 'text-brand' : done ? 'text-ink-700' : 'text-ink-500')}>
                {done ? <Check size={12} className="shrink-0 text-brand" aria-hidden="true" /> : <span>{n}.</span>}
                <span className="min-w-0">{name}</span>
              </span>
            </button>
          )
        })}
      </div>
    </div>
  )
}
