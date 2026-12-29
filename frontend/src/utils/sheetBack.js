import { useEffect, useRef } from 'react'

// The phone's Back closes the open sheet first. While any sheet is open there is one extra step in the browser
// history; Back takes that step and closes the sheet on top. Closing the sheet another way takes the step back.
const open = []
let taking = false
let waiting = null

const onStep = () => Boolean(window.history.state?.sheet)

const settle = () => {
  waiting = null
  if (open.length && !onStep()) window.history.pushState({ ...window.history.state, sheet: true }, '')
  else if (!open.length && onStep()) {
    taking = true
    window.history.back()
  }
}
// A moment later, so that one sheet opening as another closes keeps the same step.
const later = () => {
  if (waiting === null) waiting = setTimeout(settle, 0)
}

if (typeof window !== 'undefined') {
  // After a reload no sheet is open.
  if (onStep()) {
    const { sheet: _sheet, ...state } = window.history.state
    window.history.replaceState(state, '')
  }
  window.addEventListener('popstate', () => {
    if (taking) taking = false
    else if (open.length) open.at(-1).current?.()
    later()
  })
}

export function useSheetBack(isOpen, onClose) {
  const close = useRef(onClose)
  useEffect(() => { close.current = onClose })
  useEffect(() => {
    if (!isOpen) return undefined
    open.push(close)
    later()
    return () => {
      open.splice(open.indexOf(close), 1)
      later()
    }
  }, [isOpen])
}
