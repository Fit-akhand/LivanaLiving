import { useCallback, useEffect, useRef, useState } from 'react'
import { Camera, RefreshCw } from 'lucide-react'
import { Button } from '../ui'
import { Modal } from '../modals/Modal'

// Opens the camera in the app and hands back the picture as a file. Where the browser cannot open the
// camera here, the phone's own camera is offered instead.
function CameraModal({ title, onClose, onPhoto }) {
  const video = useRef(null)
  const fallback = useRef(null)
  const [facing, setFacing] = useState('environment')
  const [shot, setShot] = useState(null)
  const [error, setError] = useState('')
  const [ready, setReady] = useState(false)

  useEffect(() => {
    if (shot) return undefined
    let stream
    let closed = false
    setReady(false)
    setError('')
    const start = async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error('unsupported')
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: facing, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false })
        if (closed) return stream.getTracks().forEach((t) => t.stop())
        video.current.srcObject = stream
        await video.current.play()
        setReady(true)
      } catch (e) {
        if (!closed) setError(e?.name === 'NotAllowedError' ? 'Camera permission was refused. Allow the camera for this site, or use the button below.' : 'The camera could not be opened here. Use the button below.')
      }
      return undefined
    }
    start()
    return () => {
      closed = true
      stream?.getTracks().forEach((t) => t.stop())
    }
  }, [facing, shot])

  useEffect(() => () => { if (shot) URL.revokeObjectURL(shot.url) }, [shot])

  const capture = () => {
    const v = video.current
    const canvas = document.createElement('canvas')
    const scale = Math.min(1, 1600 / v.videoWidth)
    canvas.width = Math.round(v.videoWidth * scale)
    canvas.height = Math.round(v.videoHeight * scale)
    canvas.getContext('2d').drawImage(v, 0, 0, canvas.width, canvas.height)
    canvas.toBlob((blob) => {
      if (blob) setShot({ file: new File([blob], `camera-${Date.now()}.jpg`, { type: 'image/jpeg' }), url: URL.createObjectURL(blob) })
    }, 'image/jpeg', 0.85)
  }

  const use = (file) => { onPhoto(file); onClose() }

  return (
    <Modal open wide title={title} onClose={onClose} footer={
      shot
        ? <><Button variant="secondary" onClick={() => setShot(null)}>Retake</Button><Button onClick={() => use(shot.file)}>Use this photo</Button></>
        : <><Button variant="secondary" onClick={() => setFacing((f) => (f === 'environment' ? 'user' : 'environment'))}><RefreshCw size={15} /> Switch camera</Button><Button disabled={!ready} onClick={capture}><Camera size={16} /> {ready || error ? 'Click photo' : 'Opening camera…'}</Button></>
    }>
      <div className="grid gap-3">
        {shot ? <img src={shot.url} alt="The photo you took" className="max-h-[55vh] w-full rounded-xl object-contain" /> : <video ref={video} playsInline muted aria-label="Camera preview" className={`max-h-[55vh] w-full rounded-xl bg-black object-contain ${error ? 'hidden' : ''}`} />}
        {error && !shot ? <p className="text-sm text-warning" role="alert">{error}</p> : null}
        {!shot ? (
          <div>
            <input ref={fallback} type="file" accept="image/*" capture="environment" className="sr-only" aria-label="Use the phone camera" onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; if (file) use(file) }} />
            {error ? <Button type="button" variant="secondary" onClick={() => fallback.current?.click()}>Open phone camera</Button> : null}
          </div>
        ) : null}
      </div>
    </Modal>
  )
}

export function PhotoButton({ onPhoto, title = 'Take photo', label = 'Take photo', disabled }) {
  const [open, setOpen] = useState(false)
  const close = useCallback(() => setOpen(false), [])
  return (
    <>
      <Button type="button" size="sm" disabled={disabled} onClick={() => setOpen(true)}><Camera size={15} /> {label}</Button>
      {open ? <CameraModal title={title} onClose={close} onPhoto={onPhoto} /> : null}
    </>
  )
}
