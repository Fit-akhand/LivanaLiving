import { useEffect, useState } from 'react'
import { useLocation } from 'react-router-dom'

// What was chosen on a page (filter, search, tab), kept for when the person comes back to it with Back.
// It belongs to that one visit: opening the page again from the menu starts fresh.
const kept = new Map()

export function useKept(name, initial) {
  const { key } = useLocation()
  const [value, setValue] = useState(() => (kept.has(`${key}:${name}`) ? kept.get(`${key}:${name}`) : typeof initial === 'function' ? initial() : initial))
  useEffect(() => { kept.set(`${key}:${name}`, value) }, [key, name, value])
  return [value, setValue]
}
