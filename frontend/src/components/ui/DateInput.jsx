// A date typed and shown as day/month/year (dd/mm/yyyy), whatever the browser's own date format is. The value
// the form keeps is still "YYYY-MM-DD", so nothing else has to change. A small calendar button picks a date too.
import { useEffect, useRef, useState } from 'react'
import { CalendarDays } from 'lucide-react'
import { Input } from './index.jsx'

const toText = (iso) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''))
  return m ? `${m[3]}/${m[2]}/${m[1]}` : ''
}

export const toIso = (text) => {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(text)
  if (!m) return ''
  const [d, mo, y] = [Number(m[1]), Number(m[2]), Number(m[3])]
  const date = new Date(Date.UTC(y, mo - 1, d))
  const real = date.getUTCFullYear() === y && date.getUTCMonth() === mo - 1 && date.getUTCDate() === d && y >= 1900
  return real ? `${m[3]}-${m[2]}-${m[1]}` : ''
}

// "12072026" -> "12/07/2026" while typing.
export const maskDate = (raw) => {
  const digits = String(raw).replace(/\D/g, '').slice(0, 8)
  return [digits.slice(0, 2), digits.slice(2, 4), digits.slice(4)].filter(Boolean).join('/')
}

export function DateInput({ value = '', onChange, min, max, className = '', disabled, required, name, id, ...rest }) {
  const [text, setText] = useState(toText(value))
  const box = useRef(null)
  const picker = useRef(null)

  // A value changed from outside (a reset, a different record) replaces what is typed.
  useEffect(() => {
    setText((current) => (toIso(current) === (value || '') ? current : toText(value)))
  }, [value])

  const iso = toIso(text)
  useEffect(() => {
    if (!box.current) return
    let problem = ''
    if (text && !iso) problem = 'Enter the date as dd/mm/yyyy.'
    else if (iso && min && iso < min) problem = `Choose ${toText(min)} or a later date.`
    else if (iso && max && iso > max) problem = `Choose ${toText(max)} or an earlier date.`
    box.current.setCustomValidity(problem)
  }, [text, iso, min, max])

  const emit = (next) => onChange?.({ target: { value: next, name } })
  const type = (event) => {
    const masked = maskDate(event.target.value)
    setText(masked)
    emit(toIso(masked))
  }
  const choose = (event) => {
    setText(toText(event.target.value))
    emit(event.target.value || '')
  }
  const open = () => {
    if (disabled || !picker.current) return
    if (picker.current.showPicker) picker.current.showPicker()
    else picker.current.focus()
  }

  return (
    <div className="relative">
      <Input
        ref={box}
        id={id}
        name={name}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        placeholder="dd/mm/yyyy"
        maxLength={10}
        value={text}
        onChange={type}
        disabled={disabled}
        required={required}
        className={`pr-11 tabular ${className}`}
        {...rest}
      />
      <button type="button" onClick={open} disabled={disabled} aria-label="Open calendar" className="absolute inset-y-0 right-0 grid w-11 place-items-center rounded-r-xl text-ink-500 hover:text-ink-950 disabled:opacity-40">
        <CalendarDays size={18} aria-hidden="true" />
      </button>
      <input ref={picker} type="date" tabIndex={-1} aria-hidden="true" min={min} max={max} value={iso} onChange={choose} className="pointer-events-none absolute bottom-0 right-0 h-0 w-0 opacity-0" />
    </div>
  )
}
