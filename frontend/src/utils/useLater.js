import { useEffect, useState } from 'react'

// The value once it has stopped changing for a moment, so a search does not ask the server at every letter.
export function useLater(value, ms = 300) {
  const [later, setLater] = useState(value)
  useEffect(() => {
    const timer = setTimeout(() => setLater(value), ms)
    return () => clearTimeout(timer)
  }, [value, ms])
  return later
}
