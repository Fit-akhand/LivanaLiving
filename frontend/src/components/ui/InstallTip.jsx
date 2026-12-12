// "Use as an app": shown on the sign-in page unless the app is already installed. Where the browser offers
// to install, the button opens that; otherwise it shows the steps.
import { useEffect, useState } from 'react'
import { Download } from 'lucide-react'
import { Button } from './index'

// The browser may offer before this box is on screen, so the offer is kept as soon as the app loads.
let offer = null
const listeners = new Set()
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault()
    offer = event
    listeners.forEach((tell) => tell(event))
  })
}

export function InstallTip({ className = '' }) {
  const [prompt, setPrompt] = useState(offer)
  const [steps, setSteps] = useState(false)
  const [done, setDone] = useState(false)
  useEffect(() => {
    listeners.add(setPrompt)
    const installed = () => setDone(true)
    window.addEventListener('appinstalled', installed)
    return () => { listeners.delete(setPrompt); window.removeEventListener('appinstalled', installed) }
  }, [])

  const standalone = typeof window !== 'undefined' && (window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone)
  if (done || standalone) return null
  const iphone = typeof navigator !== 'undefined' && /iPhone|iPad|iPod/i.test(navigator.userAgent)

  const install = async () => {
    if (!prompt) return setSteps(true)
    prompt.prompt()
    await prompt.userChoice.catch(() => null)
    offer = null
    setPrompt(null)
    return undefined
  }

  return (
    <div className={`flex items-start gap-3 rounded-2xl border border-line bg-card px-3.5 py-3 text-sm shadow-[var(--ll-shadow)] ${className}`} role="note">
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-brand-soft text-brand" aria-hidden="true"><Download size={16} /></span>
      <div className="min-w-0 flex-1">
        <p className="font-semibold text-ink-950">Use Livana Living as an app</p>
        <p className="mt-0.5 leading-snug text-ink-600">Open it from your home screen, full screen.</p>
        <Button type="button" size="sm" className="mt-2" onClick={install}>Download app</Button>
        {steps ? (
          <p className="mt-2 leading-snug text-ink-700" role="status">
            {iphone ? 'On iPhone: open this page in Safari, tap Share, then “Add to Home Screen”.' : 'Open the browser menu (⋮), then tap “Install app” or “Add to Home screen”.'}
          </p>
        ) : null}
      </div>
    </div>
  )
}
