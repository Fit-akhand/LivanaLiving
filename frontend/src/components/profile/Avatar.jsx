// A round picture, or the person's initials when there is none.
import { initials } from '../../utils/format'

export function Avatar({ name, src, size = 40, className = '' }) {
  const style = { width: size, height: size, fontSize: Math.max(11, Math.round(size / 3)) }
  if (src) return <img src={src} alt="" style={style} className={`shrink-0 rounded-full border border-line object-cover ${className}`} />
  return <span aria-hidden="true" style={style} className={`flex shrink-0 items-center justify-center rounded-full bg-brand-soft font-bold text-brand ${className}`}>{initials(name)}</span>
}
