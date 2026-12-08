// Everyone edits their own name and picture here. The phone number is shown but cannot be changed.
import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Trash2, Upload } from 'lucide-react'
import { authApi } from '../../services/authApi'
import { myPictureApi } from '../../services/apis'
import { Button, Field, Input } from '../ui'
import { Modal } from '../modals/Modal'
import { PhotoButton } from '../camera/PhotoButton'
import { Avatar } from './Avatar'
import { toast } from '../../store/toastStore'
import { useAuthStore } from '../../store/authStore'
import { compressImage } from '../../utils/imageCompress'
import { useMyPicture } from './useMyPicture'

export function ProfileEditModal({ open, onClose }) {
  const user = useAuthStore((s) => s.user)
  const setUser = useAuthStore((s) => s.setUser)
  const qc = useQueryClient()
  const picture = useMyPicture(user)
  const [name, setName] = useState(user?.name || '')
  const [busy, setBusy] = useState(false)
  const refreshPicture = () => qc.invalidateQueries({ queryKey: ['my-picture'] })

  const saveName = useMutation({
    mutationFn: () => authApi.updateMe({ name: name.trim() }),
    onSuccess: (me) => { setUser({ ...user, name: me.name }); qc.invalidateQueries(); toast.success('Profile saved.'); onClose() },
    onError: (e) => toast.error(e.errors?.[0]?.message || e.message),
  })

  const send = async (file) => {
    setBusy(true)
    try {
      const ready = await compressImage(file)
      if (ready.size > 4 * 1024 * 1024) throw new Error('The picture is larger than 4 MB. Choose a smaller one.')
      await myPictureApi.save(ready)
      await refreshPicture()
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
    try { await myPictureApi.remove(); await refreshPicture(); toast.success('Picture removed.') } catch (error) { toast.error(error.message) } finally { setBusy(false) }
  }
  const submit = (e) => {
    e.preventDefault()
    if (name.trim().length < 2) return toast.error('Enter your name.')
    return name.trim() === user?.name ? onClose() : saveName.mutate()
  }

  return (
    <Modal open={open} title="Edit profile" onClose={onClose} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" form="edit-profile" loading={saveName.isPending}>Save</Button></>}>
      <form id="edit-profile" className="grid gap-5" onSubmit={submit}>
        <div className="flex flex-wrap items-center gap-4">
          <Avatar name={user?.name} src={picture} size={88} />
          <div className="grid min-w-0 flex-1 basis-44 gap-2">
            <PhotoButton title="Profile picture" disabled={busy} label="Take photo" onPhoto={send} />
            <label className={`inline-flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-ink-200 px-3 py-2.5 text-sm font-medium text-ink-700 hover:border-brand hover:text-ink-950 focus-within:ring-4 focus-within:ring-brand/20 ${busy ? 'pointer-events-none opacity-60' : ''}`}>
              <Upload size={16} />{busy ? 'Working…' : picture ? 'Change picture' : 'Upload picture'}
              <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={pick} />
            </label>
            {picture ? <button type="button" disabled={busy} onClick={remove} className="inline-flex items-center justify-center gap-1.5 text-sm text-ink-600 hover:text-danger"><Trash2 size={14} /> Remove picture</button> : null}
          </div>
        </div>
        <Field label="Name" required><Input value={name} maxLength={100} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="Phone" hint="The phone number is your sign-in. Ask the owner to change it."><Input value={user?.phone || ''} disabled readOnly /></Field>
      </form>
    </Modal>
  )
}
