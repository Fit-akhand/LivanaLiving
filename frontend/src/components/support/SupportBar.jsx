import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Eye, Wrench } from 'lucide-react'
import { supportApi } from '../../services/apis'
import { Button, Select } from '../ui'
import { useAuthStore } from '../../store/authStore'
import { usePropertyStore } from '../../store/propertyStore'
import { homePath } from '../../config/authz'
import { toast } from '../../store/toastStore'
import { asArray } from '../../utils/collections'

const GROUPS = [['PROPERTY_MANAGER', 'Managers'], ['STAFF', 'Staff'], ['TENANT', 'Tenants']]
const ROLE = { PROPERTY_MANAGER: 'manager', STAFF: 'staff', TENANT: 'tenant' }

// A full reload, so that nothing read for one person stays on screen for another.
const open = (path) => {
  usePropertyStore.getState().setCurrentPropertyId('')
  window.location.assign(path)
}

function Picker() {
  const [busy, setBusy] = useState(false)
  const query = useQuery({ queryKey: ['support-view-options'], queryFn: supportApi.viewOptions, staleTime: 60000 })
  const people = asArray(query.data?.people)
  const choose = async (userId) => {
    if (!userId) return
    setBusy(true)
    try {
      await supportApi.view(userId)
      open(homePath(people.find((p) => p.userId === userId)?.role))
    } catch (e) {
      toast.error(e.message)
      setBusy(false)
    }
  }
  return (
    <Select aria-label="View as another person" value="" disabled={busy || query.isLoading} onChange={(e) => choose(e.target.value)} className="!h-11 w-full text-sm sm:w-72">
      <option value="">{query.isLoading ? 'Loading…' : 'View as manager, staff or tenant…'}</option>
      {GROUPS.map(([role, label]) => {
        const group = people.filter((p) => p.role === role)
        return group.length ? (
          <optgroup key={role} label={label}>
            {group.map((p) => <option key={p.userId} value={p.userId}>{p.name}{p.property ? ` · ${p.property}` : ''}</option>)}
          </optgroup>
        ) : null
      })}
    </Select>
  )
}

// Shown on every screen to the maintenance login, so it is always clear who is looking.
export function SupportBar() {
  const user = useAuthStore((s) => s.user)
  const [leaving, setLeaving] = useState(false)
  if (!user?.isSupport && !user?.support) return null

  const back = async () => {
    setLeaving(true)
    try {
      await supportApi.leaveView()
      open('/dashboard')
    } catch (e) {
      toast.error(e.message)
      setLeaving(false)
    }
  }

  return (
    <div role="status" className="no-print flex flex-wrap items-center justify-between gap-2 border-b border-gold/50 bg-gold-soft px-4 py-2 text-sm sm:px-6 lg:px-8">
      {user.support ? (
        <>
          <p className="flex items-center gap-2 text-ink-950"><Eye size={16} className="shrink-0" aria-hidden="true" /><span>Admin view: you see what <strong>{user.name}</strong> ({ROLE[user.role] || 'user'}) sees. Look only.</span></p>
          <Button size="sm" loading={leaving} onClick={back}>Back to admin</Button>
        </>
      ) : (
        <>
          <p className="flex items-center gap-2 text-ink-950"><Wrench size={16} className="shrink-0" aria-hidden="true" /><span><strong>Maintenance admin.</strong> Money, prices, agreements and accounts stay with the owner.</span></p>
          <Picker />
        </>
      )}
    </div>
  )
}
