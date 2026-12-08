// "Add to home screen": once added, the site opens like an app. Android can install it with one tap; an iPhone needs
// Share, then Add to Home Screen. Shown on phones only, never inside the installed app, and it can be dismissed.
import { useEffect, useState } from 'react'
import { Download, Share, X } from 'lucide-react'
import { Button } from './index'

const KEY = 'livana-install-tip'
const read = () => { try { return localStorage.getItem(KEY) === 'closed' } catch { return false } }
const remember = () => { try { localStorage.setItem(KEY, 'closed') } catch { /* storage unavailable */ } }

export function InstallTip({ className = '' }) {
  const [closed, setClosed] = useState(read)
  const [prompt, setPrompt] = useState(null)
  useEffect(() => {
    const ask = (event) => { event.preventDefault(); setPrompt(event) }
    window.addEventListener('beforeinstallprompt', ask)
    return () => window.removeEventListener('beforeinstallprompt', ask)
  }, [])

  const installed = typeof window !== 'undefined' && (window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone)
  const phone = typeof navigator !== 'undefined' && /Android|iPhone|iPad|iPod/i.test(navigator.userAgent)
  if (closed || installed || !phone) return null
  const iphone = /iPhone|iPad|iPod/i.test(navigator.userAgent)

  const close = () => { remember(); setClosed(true) }
  const install = async () => {
    if (!prompt) return
    prompt.prompt()
    await prompt.userChoice.catch(() => null)
    setPrompt(null)
    close()
  }

  return (
    <div className={`flex items-center gap-2.5 rounded-2xl border border-line bg-card px-3 py-2.5 text-xs shadow-[var(--ll-shadow)] sm:items-start sm:gap-3 sm:p-3.5 sm:text-sm ${className}`} role="note">
      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-brand-soft text-brand sm:h-9 sm:w-9" aria-hidden="true">{iphone ? <Share size={16} /> : <Download size={16} />}</span>
      <div className="min-w-0 flex-1">
        <p className="font-semibold text-ink-950">Keep Livana Living on your phone</p>
        <p className="mt-0.5 leading-snug text-ink-600">
          {iphone ? 'Tap Share → “Add to Home Screen” to open like an app.' : prompt ? 'Add to your home screen to open full screen.' : 'Open menu (⋮) → “Install app” or “Add to Home screen”.'}
        </p>
        {prompt ? <Button size="sm" className="mt-1.5" onClick={install}>Add to home screen</Button> : null}
      </div>
      <button type="button" onClick={close} aria-label="Hide this tip" className="grid h-7 w-7 shrink-0 place-items-center rounded-full text-ink-500 hover:bg-ink-50 hover:text-ink-950"><X size={15} /></button>
    </div>
  )
}
