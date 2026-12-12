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

      <div className="flex items-center gap-1.5" role="list" aria-label="Steps">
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
              onClick={() => canJump && onStep(n)}
              aria-current={active ? 'step' : undefined}
              title={name}
              className={cx(
                'group flex h-2 flex-1 items-center rounded-full transition-all duration-300',
                done ? 'bg-brand hover:brightness-110 cursor-pointer' : active ? 'bg-brand shadow-[0_0_8px_rgba(58,98,216,.4)]' : 'bg-line',
                !canJump && 'cursor-default'
              )}
            >
              <span className="sr-only">
                {n}. {name}
              </span>
            </button>
          )
        })}
      </div>

      {/* Tappable step pills on wider screens or quick jump back */}
      <div className="flex flex-wrap gap-1.5">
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
              onClick={() => canJump && onStep(n)}
              className={cx(
                'inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold transition',
                active
                  ? 'bg-brand-soft text-brand ring-1 ring-brand/30'
                  : done
                    ? 'bg-ink-50 text-ink-700 hover:bg-brand-soft/60 hover:text-brand'
                    : 'text-ink-400'
              )}
            >
              {done ? <Check size={11} className="text-brand" aria-hidden="true" /> : <span>{n}.</span>}
              <span>{name}</span>
            </button>
          )
        })}
      </div>
    </div>
  )
}
