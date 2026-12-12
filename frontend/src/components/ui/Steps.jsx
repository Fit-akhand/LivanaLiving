import { Button } from './index'

// The step bar at the top of a step-by-step form.
export function StepProgress({ names, step }) {
  return (
    <div>
      <p className="text-xs font-medium uppercase tracking-wide text-ink-600">Step {step} of {names.length}: {names[step - 1]}</p>
      <div className="mt-2 flex gap-1.5" aria-hidden="true">
        {names.map((n, i) => <span key={n} className={`h-1.5 flex-1 rounded-full ${i < step ? 'bg-brand' : 'bg-line'}`} />)}
      </div>
    </div>
  )
}

// Back and Next (or the final button), kept in view above the phone's bottom menu.
export function StepActions({ onBack, last, finalLabel, loading }) {
  return (
    <div className="sticky bottom-[calc(4.25rem+env(safe-area-inset-bottom))] z-30 -mx-1 flex gap-3 border-t border-line bg-card/95 p-3 backdrop-blur lg:bottom-0">
      <Button type="button" variant="secondary" onClick={onBack}>Back</Button>
      <Button type="submit" size="lg" className="flex-1" loading={loading}>{last ? finalLabel : 'Next'}</Button>
    </div>
  )
}
