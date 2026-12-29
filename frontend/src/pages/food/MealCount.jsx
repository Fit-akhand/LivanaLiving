import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { foodMenuApi, residentApi } from '../../services/apis'
import { Card, ErrorState, Select, Skeleton } from '../../components/ui'
import { toast } from '../../store/toastStore'
import { plusDays, todayIndia, WEEKDAYS } from '../../utils/dates'
import { formatDate } from '../../utils/format'
import { MEALS } from '../../utils/menu'

const mealName = (id) => MEALS.find((m) => m.id === id)?.label || id
const dayName = (day) => `${WEEKDAYS[new Date(day).getUTCDay()]}, ${formatDate(day)}`

// For the kitchen: how many eat each meal, and who does not.
export function MealCount({ propertyId }) {
  const today = todayIndia()
  const [day, setDay] = useState(() => plusDays(today, 1))
  const query = useQuery({ queryKey: ['meal-count', propertyId, day], queryFn: () => foodMenuApi.count(propertyId, day), enabled: Boolean(propertyId) })
  return (
    <Card className="mb-5 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-display text-xl text-ink-950">How many will eat</h2>
        <Select className="max-w-64" aria-label="Day" value={day} onChange={(e) => setDay(e.target.value)}>
          {Array.from({ length: 8 }, (_, i) => plusDays(today, i)).map((d, i) => <option key={d} value={d}>{i === 0 ? `Today, ${formatDate(d)}` : i === 1 ? `Tomorrow, ${formatDate(d)}` : dayName(d)}</option>)}
        </Select>
      </div>
      {query.isLoading ? <Skeleton className="mt-4 h-24 w-full" /> : null}
      {query.isError ? <div className="mt-4"><ErrorState message={query.error.message} onRetry={query.refetch} /></div> : null}
      {query.data && !query.data.residents ? <p className="mt-3 text-sm text-ink-600">Nobody lives here on that day.</p> : null}
      {query.data?.residents ? (
        <dl className="mt-4 grid gap-3 sm:grid-cols-2">
          {query.data.meals.map((m) => (
            <div key={m.meal} className="rounded-xl border border-line p-3">
              <div className="flex items-baseline justify-between gap-2">
                <dt className="font-medium text-ink-950">{mealName(m.meal)}</dt>
                <dd className="tabular"><strong className="text-2xl text-ink-950">{m.eating}</strong> <span className="text-sm text-ink-600">of {query.data.residents}</span></dd>
              </div>
              <dd className="mt-1 text-sm text-ink-600">{m.notEating.length ? `Not eating: ${m.notEating.map((p) => `${p.name}${p.room ? ` (${p.room})` : ''}`).join(', ')}` : 'Everybody eats'}</dd>
            </div>
          ))}
        </dl>
      ) : null}
    </Card>
  )
}

// For the resident: the next 7 days, one tap for each meal.
export function MyMeals() {
  const qc = useQueryClient()
  const query = useQuery({ queryKey: ['my-meals'], queryFn: residentApi.meals })
  const save = useMutation({
    mutationFn: residentApi.saveMeals,
    onSuccess: ({ day, skip }) => qc.setQueryData(['my-meals'], (old) => old && { ...old, days: old.days.map((d) => (d.day === day ? { ...d, skip } : d)) }),
    onError: (e) => { toast.error(e.errors?.[0]?.message || e.message); query.refetch() },
  })
  if (query.isLoading) return <Skeleton className="mt-5 h-64 w-full" />
  if (query.isError) return <div className="mt-5"><ErrorState message={query.error.message} onRetry={query.refetch} /></div>
  const flip = (d, meal) => save.mutate({ day: d.day, skip: d.skip.includes(meal) ? d.skip.filter((m) => m !== meal) : [...d.skip, meal] })
  return (
    <Card className="mt-5 p-5">
      <h2 className="font-display text-xl text-ink-950">Not eating with us?</h2>
      <p className="mt-1 text-sm text-ink-600">Tap a meal you will not eat, so no food is wasted. You can change a day until it begins.</p>
      <ul className="mt-3 divide-y divide-line">
        {query.data.days.map((d) => (
          <li key={d.day} className="grid gap-2 py-3 sm:grid-cols-[12rem_1fr] sm:items-center">
            <span className="text-sm font-medium text-ink-950">{dayName(d.day)}</span>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {query.data.meals.map((meal) => {
                const off = d.skip.includes(meal)
                return (
                  <button key={meal} type="button" aria-pressed={off} disabled={save.isPending} onClick={() => flip(d, meal)} aria-label={`${mealName(meal)}: ${off ? 'not eating' : 'eating'}`}
                    className={`min-h-11 rounded-xl border px-2 py-1.5 text-sm font-medium focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand/20 ${off ? 'border-danger/40 bg-danger-bg text-danger' : 'border-line bg-card text-ink-950'}`}>
                    <span className="block">{mealName(meal)}</span>
                    <span className="block text-xs font-normal">{off ? 'Not eating' : 'Eating'}</span>
                  </button>
                )
              })}
            </div>
          </li>
        ))}
      </ul>
    </Card>
  )
}
