import { useLayoutEffect, useRef, useState } from 'react'

// One sideways row that never ends. Three identical copies sit side by side; when the scroll reaches the first
// or the last copy it quietly jumps one copy, so the first tile follows the last. When everything already fits
// on the screen it is a plain row, with one copy.
export function EndlessRow({ items, className = '' }) {
  const box = useRef(null)
  const [loop, setLoop] = useState(true)

  useLayoutEffect(() => {
    const el = box.current
    if (!el) return undefined
    const measure = () => {
      const copy = el.scrollWidth / (loop ? 3 : 1)
      if (loop && copy <= el.clientWidth + 1) setLoop(false)
      if (!loop && copy > el.clientWidth + 1) setLoop(true)
    }
    measure()
    if (loop) el.scrollLeft = el.scrollWidth / 3
    const watch = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)
    watch?.observe(el)
    return () => watch?.disconnect()
  }, [loop, items.length])

  const onScroll = () => {
    const el = box.current
    if (!loop || !el) return
    const copy = el.scrollWidth / 3
    if (el.scrollLeft >= copy * 2) el.scrollLeft -= copy
    else if (el.scrollLeft <= 0) el.scrollLeft += copy
  }

  const copies = loop ? [0, 1, 2] : [0]
  return (
    <ul ref={box} onScroll={onScroll} className={`-mx-1 flex gap-2.5 overflow-x-auto overscroll-x-contain px-1 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ${className}`}>
      {copies.flatMap((c) =>
        items.map((item) => (
          <li key={`${c}-${item.key}`} aria-hidden={c === 1 || c === 2 ? 'true' : undefined} className="w-[148px] shrink-0">
            {item.render(c === 0 ? {} : { tabIndex: -1 })}
          </li>
        ))
      )}
    </ul>
  )
}
