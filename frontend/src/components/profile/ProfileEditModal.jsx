// Everyone edits their own name, email, mobile number and picture here.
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
import { ROLES } from '../../config/permissions'
import { compressImage } from '../../utils/imageCompress'
import { useMyPictureInfo } from './useMyPicture'
import { fieldErrors } from '../../services/apiClient'

export function ProfileEditModal({ open, onClose }) {
  const user = useAuthStore((s) => s.user)
  const setUser = useAuthStore((s) => s.setUser)
  const qc = useQueryClient()
  const { url: picture, own: ownPicture } = useMyPictureInfo(user)
  const [name, setName] = useState(user?.name || '')
  const [email, setEmail] = useState(user?.email || '')
  const [phone, setPhone] = useState(user?.phone || '')
  const [errors, setErrors] = useState({})
  const [busy, setBusy] = useState(false)
  const isOwner = user?.role === ROLES.BUSINESS_OWNER
  // A resident's name (as on the ID) and mobile number are set by the property team.
  const locked = user?.role === ROLES.TENANT
  const refreshPicture = () => qc.invalidateQueries({ queryKey: ['my-picture'] })

  const saveProfile = useMutation({
    mutationFn: (payload) => authApi.updateMe(payload),
    onSuccess: (me) => {
      setUser({ ...user, name: me.name, phone: me.phone, email: me.email })
      qc.invalidateQueries()
      toast.success('Profile saved.')
      onClose()
    },
    onError: (e) => {
      setErrors(fieldErrors(e))
      toast.error(e.errors?.[0]?.message || e.message)
    },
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
    setErrors({})
    const cleanName = name.trim()
    const cleanEmail = email.trim().toLowerCase()
    const cleanPhone = phone.trim().replace(/[\s-]/g, '')

    if (cleanName.length < 2) return toast.error('Enter your name.')
    if (!/^\+?[0-9]{10,15}$/.test(cleanPhone)) return toast.error('Enter a valid 10 to 15 digit mobile number.')
    if (isOwner && !cleanEmail) return toast.error('Email is required for the owner account.')
    if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) return toast.error('Enter a valid email address.')

    const unchanged =
      cleanName === (user?.name || '') &&
      cleanPhone === (user?.phone || '') &&
      cleanEmail === (user?.email || '').toLowerCase()

    if (unchanged) return onClose()
    return saveProfile.mutate(locked ? { email: cleanEmail } : { name: cleanName, phone: cleanPhone, email: cleanEmail })
  }

  return (
    <Modal open={open} title="Edit profile" onClose={onClose} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" form="edit-profile" loading={saveProfile.isPending}>Save changes</Button></>}>
      <form id="edit-profile" className="grid gap-4" onSubmit={submit}>
        <div className="flex flex-wrap items-center gap-4">
          <Avatar name={user?.name} src={picture} size={88} />
          <div className="grid min-w-0 flex-1 basis-44 gap-2">
            <PhotoButton title="Profile picture" disabled={busy} label="Take photo" onPhoto={send} />
            <label className={`inline-flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-ink-200 px-3 py-2.5 text-sm font-medium text-ink-700 hover:border-brand hover:text-ink-950 focus-within:ring-4 focus-within:ring-brand/20 ${busy ? 'pointer-events-none opacity-60' : ''}`}>
              <Upload size={16} />{busy ? 'Working…' : ownPicture ? 'Change picture' : 'Upload picture'}
              <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={pick} />
            </label>
            {ownPicture ? <button type="button" disabled={busy} onClick={remove} className="inline-flex items-center justify-center gap-1.5 text-sm text-ink-600 hover:text-danger"><Trash2 size={14} /> Remove picture</button> : null}
          </div>
        </div>
        <Field label="Full name" required error={errors.name} hint={locked ? 'As on your ID. Ask your manager if it needs a change.' : undefined}>
          <Input value={name} maxLength={100} onChange={(e) => setName(e.target.value)} autoComplete="name" disabled={locked} />
        </Field>
        <Field label="Email" required={isOwner} error={errors.email} hint="Used for sign-in, alerts and password recovery.">
          <Input type="email" placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
        </Field>
        <Field label="Mobile number" required error={errors.phone} hint={locked ? 'Checked by your property team. Ask your manager if it needs a change.' : 'Used to sign in and receive SMS / WhatsApp alerts.'}>
          <Input inputMode="tel" placeholder="10-digit mobile number" value={phone} onChange={(e) => setPhone(e.target.value)} autoComplete="tel" disabled={locked} />
        </Field>
      </form>
    </Modal>
  )
}
