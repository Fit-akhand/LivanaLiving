// Take, upload, change or remove your own profile picture. A resident with no picture of their own sees the photo
// taken when they booked; that photo stays on file whatever they do here.
import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Trash2, Upload } from 'lucide-react'
import { myPictureApi } from '../../services/apis'
import { PhotoButton } from '../camera/PhotoButton'
import { Avatar } from './Avatar'
import { toast } from '../../store/toastStore'
import { compressImage } from '../../utils/imageCompress'
import { useMyPictureInfo } from './useMyPicture'

export function ProfilePicture({ user, size = 88 }) {
  const qc = useQueryClient()
  const { url, own, isLivePhoto } = useMyPictureInfo(user)
  const [busy, setBusy] = useState(false)
  const refresh = () => qc.invalidateQueries({ queryKey: ['my-picture'] })

  const send = async (file) => {
    setBusy(true)
    try {
      const ready = await compressImage(file)
      if (ready.size > 4 * 1024 * 1024) throw new Error('The picture is larger than 4 MB. Choose a smaller one.')
      await myPictureApi.save(ready)
      await refresh()
      toast.success('Profile picture saved.')
    } catch (error) {
      toast.error(error.message)
    } finally {
      setBusy(false)
    }
  }
  const pick = (event) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (file) send(file)
  }
  const remove = async () => {
    setBusy(true)
    try { await myPictureApi.remove(); await refresh(); toast.success('Picture removed.') } catch (error) { toast.error(error.message) } finally { setBusy(false) }
  }

  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-center gap-4">
        <Avatar name={user?.name} src={url} size={size} />
        <div className="grid min-w-0 flex-1 basis-44 gap-2">
          <PhotoButton title="Profile picture" disabled={busy} label="Take photo" onPhoto={send} />
          <label className={`inline-flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-ink-200 px-3 py-2.5 text-sm font-medium text-ink-700 hover:border-brand hover:text-ink-950 focus-within:ring-4 focus-within:ring-brand/20 ${busy ? 'pointer-events-none opacity-60' : ''}`}>
            <Upload size={16} />{busy ? 'Working…' : own ? 'Change picture' : 'Upload picture'}
            <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={pick} />
          </label>
          {own ? <button type="button" disabled={busy} onClick={remove} className="inline-flex items-center justify-center gap-1.5 text-sm text-ink-600 hover:text-danger"><Trash2 size={14} /> Remove picture</button> : null}
        </div>
      </div>
      {isLivePhoto ? <p className="rounded-xl bg-ink-50 p-3 text-sm text-ink-700">This is the photo taken when you booked. Add your own to replace it here; the booking photo stays on file.</p> : null}
    </div>
  )
}
