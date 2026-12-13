// The owner and the team edit their own name, email, mobile number and picture here. Residents do not: the team
// writes their name and number from the ID card.
import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { authApi } from '../../services/authApi'
import { Button, Field, Input } from '../ui'
import { Modal } from '../modals/Modal'
import { ProfilePicture } from './ProfilePicture'
import { toast } from '../../store/toastStore'
import { useAuthStore } from '../../store/authStore'
import { ROLES } from '../../config/permissions'
import { fieldErrors } from '../../services/apiClient'

export function ProfileEditModal({ open, onClose }) {
  const user = useAuthStore((s) => s.user)
  const setUser = useAuthStore((s) => s.setUser)
  const qc = useQueryClient()
  const [name, setName] = useState(user?.name || '')
  const [email, setEmail] = useState(user?.email || '')
  const [phone, setPhone] = useState(user?.phone || '')
  const [errors, setErrors] = useState({})
  const isOwner = user?.role === ROLES.BUSINESS_OWNER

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
    return saveProfile.mutate({ name: cleanName, phone: cleanPhone, email: cleanEmail })
  }

  return (
    <Modal open={open} title="Edit profile" onClose={onClose} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" form="edit-profile" loading={saveProfile.isPending}>Save changes</Button></>}>
      <form id="edit-profile" className="grid gap-4" onSubmit={submit}>
        <ProfilePicture user={user} />
        <Field label="Full name" required error={errors.name}>
          <Input value={name} maxLength={100} onChange={(e) => setName(e.target.value)} autoComplete="name" />
        </Field>
        <Field label="Email" required={isOwner} error={errors.email} hint="Used for sign-in, alerts and password recovery.">
          <Input type="email" placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
        </Field>
        <Field label="Mobile number" required error={errors.phone} hint="Used to sign in and receive SMS / WhatsApp alerts.">
          <Input inputMode="tel" placeholder="10-digit mobile number" value={phone} onChange={(e) => setPhone(e.target.value)} autoComplete="tel" />
        </Field>
      </form>
    </Modal>
  )
}
