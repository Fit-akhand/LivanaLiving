import { CalendarDays, Coffee, ConciergeBell, Cookie, Soup } from 'lucide-react'
import { FullLogo } from '../brand/Logo'
import { DAYS, MEALS } from '../../utils/menu'
import { cx } from '../../utils/format'

// The weekly menu drawn like the printed poster. It keeps its own paper colours in both themes.
// With `editable`, the same poster is filled in by typing straight into it.

const ICONS = { BREAKFAST: Coffee, LUNCH: ConciergeBell, SNACKS: Cookie, DINNER: Soup }

// "Sunday Feast: Chicken Curry + Rice" shows the heading, then the dishes joined by "+" on their own lines.
export const menuLines = (text) => {
  const value = String(text || '').trim()
  const match = /^([^:+]{2,24}):\s*(.+)$/s.exec(value)
  const parts = (match ? match[2] : value).split(/\s*\+\s*/).filter(Boolean)
  const size = parts.length > 3 ? 2 : 1
  const lines = []
  for (let i = 0; i < parts.length; i += size) lines.push(`${i ? '+ ' : ''}${parts.slice(i, i + size).join(' + ')}`)
  return { heading: match ? match[1] : null, lines }
}

function Dishes({ text }) {
  const { heading, lines } = menuLines(text)
  if (!lines.length) return <span className="text-lg" aria-label="Not served">—</span>
  return (
    <span className="block">
      {heading ? <span className="block text-base font-bold text-[#7a5f17]">{heading}:</span> : null}
      {lines.map((line) => <span key={line} className="block">{line}</span>)}
    </span>
  )
}

function Cell({ day, meal, value, editable, onChange }) {
  if (!editable) {
    const tea = /\btea\b|coffee/i.test(value || '')
    return <><Dishes text={value} />{tea ? <Coffee size={20} className="ml-auto mt-1 text-[#9a7a22]" aria-hidden="true" /> : null}</>
  }
  return (
    <textarea
      rows={3}
      value={value || ''}
      maxLength={200}
      aria-label={`${meal.label} on ${day.label}`}
      placeholder="—"
      onChange={(e) => onChange(day.id, meal.id, e.target.value)}
      className="w-full resize-y rounded-lg border border-dashed border-[#d9c792] bg-white/70 p-2 text-center text-sm leading-snug text-[#17213f] placeholder:text-[#8b8f9e] focus:border-solid focus:border-[#1e3a8a]"
    />
  )
}

function Time({ meal, timings, editable, onTime }) {
  if (editable) {
    return <input value={timings?.[meal.id] || ''} maxLength={40} aria-label={`${meal.label} time`} placeholder="Add time" onChange={(e) => onTime(meal.id, e.target.value)} className="mt-1 h-11 w-full rounded-md border border-white/40 bg-white/10 px-2 text-center text-xs font-medium text-white placeholder:text-white/70" />
  }
  return timings?.[meal.id] ? <span className="mt-0.5 block text-[11px] font-medium normal-case tracking-normal text-white/80">{timings[meal.id]}</span> : null
}

export function MenuPoster({ meals, grid, timings, note, today, propertyName, editable = false, onChange, onTime, onNote }) {
  const shown = MEALS.filter((m) => (meals?.length ? meals.includes(m.id) : true))
  const value = (day, meal) => grid[`${day.id}:${meal.id}`] || ''

  return (
    <article className="print-area overflow-hidden rounded-2xl border border-[#e6dcc0] bg-[#fcfbf8] text-[#17213f] shadow-sm [print-color-adjust:exact] [-webkit-print-color-adjust:exact]">
      <header className="relative px-4 pb-4 pt-5 sm:px-6">
        <img src="/menu-thali.svg" alt="" className="absolute right-3 top-3 h-20 w-20 sm:right-5 sm:h-28 sm:w-28" />
        <FullLogo onPaper className="h-20 w-20 sm:h-28 sm:w-28" />
        <div className="mt-4 text-center sm:mt-2">
          <h2 className="text-2xl font-semibold text-[#1e3a8a] sm:text-4xl">Weekly Food Menu</h2>
          <div className="mx-auto mt-2 flex w-56 max-w-full items-center" aria-hidden="true"><span className="h-px flex-1 bg-[#b8932f]" /><span className="mx-2 h-2 w-2 rotate-45 bg-[#b8932f]" /><span className="h-px flex-1 bg-[#b8932f]" /></div>
          {propertyName ? <p className="mt-1.5 text-sm font-semibold text-[#1e3a8a]">{propertyName}</p> : null}
        </div>
      </header>

      {/* Wide screens and paper: the table. */}
      <div className="hidden px-4 pb-4 md:block sm:px-6 print:block">
        <div className="overflow-hidden rounded-xl border border-[#d9c792]">
          <table className="w-full table-fixed border-collapse text-center text-sm">
            <thead>
              <tr className="bg-[#1e3a8a] text-white">
                <th className="w-40 border-r border-white/30 px-3 py-3 text-sm font-bold uppercase tracking-wide"><CalendarDays size={18} className="mr-2 inline" aria-hidden="true" />Days</th>
                {shown.map((meal) => {
                  const Icon = ICONS[meal.id]
                  return <th key={meal.id} className="border-r border-white/30 px-3 py-2 text-sm font-bold uppercase tracking-wide last:border-0"><Icon size={18} className="mr-2 inline" aria-hidden="true" />{meal.label}<Time meal={meal} timings={timings} editable={editable} onTime={onTime} /></th>
                })}
              </tr>
            </thead>
            <tbody>
              {DAYS.map((day) => (
                <tr key={day.id} className={cx('border-t border-[#d9c792]', day.id === today && 'bg-[#f6eed9]')}>
                  <th scope="row" className="border-r border-[#d9c792] px-3 py-3 text-left text-base font-bold">
                    <CalendarDays size={20} className="mr-2 inline text-[#1e3a8a]" aria-hidden="true" />{day.label}
                    {day.id === today ? <span className="mt-1 block text-[11px] font-bold uppercase tracking-widest text-[#7a5f17]">Today</span> : null}
                  </th>
                  {shown.map((meal) => <td key={meal.id} className="border-r border-[#d9c792] px-3 py-3 align-middle last:border-0"><Cell day={day} meal={meal} value={value(day, meal)} editable={editable} onChange={onChange} /></td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Phones: one block for each day. */}
      <div className="grid gap-3 px-3 pb-4 md:hidden print:hidden">
        {editable ? (
          <div className="grid gap-2 rounded-xl bg-[#1e3a8a] p-3">
            {shown.map((meal) => <label key={meal.id} className="grid grid-cols-[90px_1fr] items-center gap-2 text-xs font-bold uppercase text-white">{meal.label}<Time meal={meal} timings={timings} editable onTime={onTime} /></label>)}
          </div>
        ) : null}
        {DAYS.map((day) => (
          <section key={day.id} className={cx('overflow-hidden rounded-xl border border-[#d9c792]', day.id === today && 'ring-2 ring-[#7a5f17]')}>
            <h3 className="flex items-center gap-2 bg-[#1e3a8a] px-3 py-2 text-sm font-bold text-white"><CalendarDays size={16} aria-hidden="true" />{day.label}{day.id === today ? <span className="ml-auto rounded-full bg-white px-2 py-0.5 text-[10px] uppercase text-[#1e3a8a]">Today</span> : null}</h3>
            <dl className={cx('divide-y divide-[#e8dcb8]', day.id === today && 'bg-[#f6eed9]')}>
              {shown.map((meal) => {
                const Icon = ICONS[meal.id]
                return (
                  <div key={meal.id} className="grid grid-cols-[92px_1fr] gap-2 px-3 py-2.5">
                    <dt className="text-xs font-bold uppercase text-[#1e3a8a]"><Icon size={15} className="mr-1 inline" aria-hidden="true" />{meal.label}{!editable && timings?.[meal.id] ? <span className="mt-0.5 block font-medium normal-case text-[#5f6b7e]">{timings[meal.id]}</span> : null}</dt>
                    <dd className="min-w-0 text-sm">{editable ? <Cell day={day} meal={meal} value={value(day, meal)} editable onChange={onChange} /> : <Dishes text={value(day, meal)} />}</dd>
                  </div>
                )
              })}
            </dl>
          </section>
        ))}
      </div>

      {editable ? (
        <div className="px-4 pb-5 sm:px-6">
          <input value={note || ''} maxLength={300} aria-label="Note for residents" placeholder="Note for residents, e.g. Special dinner on Sunday" onChange={(e) => onNote(e.target.value)} className="h-11 w-full rounded-lg border border-dashed border-[#d9c792] bg-white/70 px-3 py-2 text-center text-sm text-[#17213f] placeholder:text-[#8b8f9e]" />
        </div>
      ) : note ? <p className="mx-4 mb-5 rounded-lg bg-[#f6eed9] px-3 py-2 text-center text-sm font-semibold text-[#1e3a8a] sm:mx-6">{note}</p> : null}
    </article>
  )
}
