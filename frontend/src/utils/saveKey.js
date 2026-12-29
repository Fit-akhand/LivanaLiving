import { useCallback, useState } from 'react'

const newKey = () => {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}

// A money form sends the same key on every try, so the server saves it once even when Save is pressed again
// after a lost connection. `renew` after a success: the next payment is a new one.
export function useSaveKey() {
  const [key, setKey] = useState(newKey)
  const renew = useCallback(() => setKey(newKey()), [])
  return [key, renew]
}
