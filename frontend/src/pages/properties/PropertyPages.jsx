import { DeleteAccountCard } from '../../components/profile/DeleteAccountCard'
import { SupportAccess } from '../../components/support/SupportAccess'
import { ROLES } from '../../config/permissions'
import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { organizationApi, propertyApi } from '../../services/apis'
import { Button, Card, Field, Input, PageHeader, Select } from '../../components/ui'
import { toast } from '../../store/toastStore'
import { fieldErrors } from '../../services/apiClient'
import { useAuthStore } from '../../store/authStore'
import { Avatar } from '../../components/profile/Avatar'
import { ProfilePicture } from '../../components/profile/ProfilePicture'
import { ProfileEditModal } from '../../components/profile/ProfileEditModal'
import { useMyPicture } from '../../components/profile/useMyPicture'

const TYPES = ['PG', 'HOSTEL', 'HOTEL', 'FLAT', 'OTHER']

export function PropertyFormPage({ mode }) {
  const { propertyId } = useParams()
  const navigate = useNavigate()
  const existing = useQuery({
    queryKey: ['property', propertyId],
    queryFn: () => propertyApi.get(propertyId),
    enabled: mode === 'edit' && Boolean(propertyId),
  })
  const [form, setForm] = useState({ name: '', type: 'HOSTEL', address: '', city: '', state: '', pincode: '' })
  const [errors, setErrors] = useState({})
  const [error, setError] = useState('')

  useEffect(() => {
    if (existing.data) {
      setForm({
        name: existing.data.name || '',
        type: existing.data.type || 'HOSTEL',
        address: existing.data.address || '',
        city: existing.data.city || '',
        state: existing.data.state || '',
        pincode: existing.data.pincode || '',
      })
    }
  }, [existing.data])

  const mutation = useMutation({
    mutationFn: (body) => (mode === 'edit' ? propertyApi.update(propertyId, body) : propertyApi.create(body)),
    onSuccess: (property) => {
      toast.success(mode === 'edit' ? 'Property updated successfully.' : 'Property created. Map its floors and rooms, then add residents bed by bed.')
      navigate(mode === 'edit' ? `/properties/${property._id || propertyId}` : `/properties/${property._id || propertyId}?tab=rooms`)
    },
    onError: (err) => {
      setErrors(fieldErrors(err))
      setError(err.message)
    },
  })

  function submit(e) {
    e.preventDefault()
    mutation.mutate(form)
  }

  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader title={mode === 'edit' ? 'Edit property' : 'Create property'} />
      <Card className="p-6">
        <form className="grid gap-4" onSubmit={submit}>
          <Field label="Name" required error={errors.name}>
            <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </Field>
          <Field label="Type" required>
            <Select value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })}>
              {TYPES.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </Select>
          </Field>
          <Field label="Address" required error={errors.address}>
            <Input value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="City" required error={errors.city}>
              <Input value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} />
            </Field>
            <Field label="State" required error={errors.state}>
              <Input value={form.state} onChange={(e) => setForm({ ...form, state: e.target.value })} />
            </Field>
            <Field label="Pincode" required error={errors.pincode}>
              <Input value={form.pincode} onChange={(e) => setForm({ ...form, pincode: e.target.value })} />
            </Field>
          </div>
          {error ? <p className="text-sm text-danger">{error}</p> : null}
          <div className="flex justify-end gap-2">
            <Button variant="secondary" type="button" onClick={() => navigate(-1)}>
              Cancel
            </Button>
            <Button type="submit" loading={mutation.isPending}>
              Save
            </Button>
          </div>
        </form>
      </Card>
    </div>
  )
}

function Item({ label, value }) {
  return (
    <div>
      <dt className="text-xs uppercase tracking-[0.14em] text-ink-400">{label}</dt>
      <dd className="mt-1">{value}</dd>
    </div>
  )
}

export function OrganizationPage() {
  const user = useAuthStore((s) => s.user)
  const qc = useQueryClient()
  const isOwner = user?.role === ROLES.BUSINESS_OWNER && !user.isSupport && !user.support
  const orgQuery = useQuery({
    queryKey: ['organization'],
    queryFn: organizationApi.get,
    enabled: user?.role === ROLES.BUSINESS_OWNER,
  })
  const [email, setEmail] = useState(null)
  const currentEmail = email ?? (orgQuery.data?.email ?? '')
  const saveOrg = useMutation({
    mutationFn: () => organizationApi.save({ email: currentEmail.trim() }),
    onSuccess: () => {
      toast.success('Organization email saved.')
      setEmail(null)
      qc.invalidateQueries({ queryKey: ['organization'] })
    },
    onError: (e) => toast.error(e.errors?.[0]?.message || e.message),
  })

  return (
    <div>
      <PageHeader
        title="Organization"
        description="Your business account."
      />
      <Card className="p-6">
        <dl className="grid gap-4 sm:grid-cols-2">
          <Item label="Signed-in owner" value={user?.name} />
          <Item label="Owner email" value={user?.email || '—'} />
          <Item label="Phone" value={user?.phone} />
          <Item label="Organization ID" value={String(user?.organization || '—')} />
          <Item label="Role" value={user?.role?.replaceAll('_', ' ')} />
          <Item label="Status" value={user?.status} />
        </dl>
        {isOwner ? (
          <form
            className="mt-6 flex flex-wrap items-end gap-3 border-t border-line pt-5"
            onSubmit={(e) => { e.preventDefault(); saveOrg.mutate() }}
          >
            <div className="min-w-[240px] flex-1">
              <Field label="Organization contact email" hint="Shown to residents for move-out notice emails (falls back to owner email if empty).">
                <Input
                  type="email"
                  placeholder={user?.email || 'management@company.com'}
                  value={currentEmail}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </Field>
            </div>
            <Button type="submit" loading={saveOrg.isPending}>Save email</Button>
          </form>
        ) : null}
      </Card>
      {isOwner ? <SupportAccess /> : null}
    </div>
  )
}

export function ProfilePage() {
  const user = useAuthStore((s) => s.user)
  const picture = useMyPicture(user)
  const [editing, setEditing] = useState(false)
  const isResident = user?.role === ROLES.TENANT
  // Residents do not edit their own profile: the team writes their name and number from the ID card.
  const canEdit = Boolean(user) && !user.isSupport && !user.support && !isResident
  return (
    <div className="max-w-xl">
      <PageHeader title="Profile" actions={canEdit ? <Button variant="secondary" onClick={() => setEditing(true)}>Edit profile</Button> : null} />
      {isResident ? (
        <Card className="mb-5 grid gap-4 p-6">
          <div className="min-w-0">
            <p className="truncate font-display text-2xl text-ink-950">{user?.name}</p>
            <p className="text-sm text-ink-600">Resident</p>
          </div>
          <ProfilePicture user={user} />
        </Card>
      ) : <Card className="mb-5 flex items-center gap-4 p-6">
        <Avatar name={user?.name} src={picture} size={72} />
        <div className="min-w-0">
          <p className="truncate font-display text-2xl text-ink-950">{user?.name}</p>
          <p className="text-sm text-ink-600">{user?.role?.replaceAll('_', ' ').toLowerCase().replace(/^./, (c) => c.toUpperCase())}</p>
        </div>
      </Card>}
      {canEdit ? <ProfileEditModal key={editing ? 'open' : 'closed'} open={editing} onClose={() => setEditing(false)} /> : null}
      <Card className="p-6">
        <dl className="grid gap-4">
          <Item label="Name" value={user?.name} />
          <Item label="Email" value={user?.email || '—'} />
          <Item label="Phone" value={user?.phone} />
          {isResident ? <p className="-mt-2 text-sm text-ink-600">Your name and mobile number come from your ID. To change them, ask the property team.</p> : null}
          <Item label="Role" value={user?.role?.replaceAll('_', ' ')} />
        </dl>
      </Card>
      {isResident ? <DeleteAccountCard /> : null}
    </div>
  )
}
