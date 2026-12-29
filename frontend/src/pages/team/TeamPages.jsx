import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { managerApi, propertyApi, staffApi } from '../../services/apis'
import { InviteShare } from '../../components/ui/InviteShare'
import { Badge, Button, Card, EmptyState, ErrorState, Field, Input, PageHeader, Select, StatusBadge, TableSkeleton, Textarea } from '../../components/ui'
import { Avatar, CardGrid, ContactButtons, Figure, ProfileCard } from '../../components/cards/ProfileCard'
import { Empty, Line, Panel, Stat } from '../../components/dashboard/parts'
import { CalendarCheck, IndianRupee, MessageCircle, MoreHorizontal, ReceiptText, ShieldAlert, ShieldCheck, Users, Plus } from 'lucide-react'
import { DataTable } from '../../components/tables/DataTable'
import { ConfirmDialog, Modal } from '../../components/modals/Modal'
import { toast } from '../../store/toastStore'
import { formatDate, formatINR, nameOf } from '../../utils/format'
import { asArray } from '../../utils/collections'
import { MANAGER_ALLOWED_PERMISSIONS, PERMISSION_GROUPS, PERMISSION_LABELS, STAFF_ALLOWED_PERMISSIONS } from '../../config/permissions'
import { usePropertyStore } from '../../store/propertyStore'
import { useAuthStore } from '../../store/authStore'
import { DateInput } from '../../components/ui/DateInput'
import { ReinviteButton } from '../../components/ui/ReinviteButton'
import { useKept } from '../../utils/useKept'

function PermissionSwitch({ checked, indeterminate, onChange, label, strong = false }) {
  const ref = (el) => { if (el) el.indeterminate = Boolean(indeterminate) && !checked }
  return (
    <label className={`flex cursor-pointer items-center gap-2.5 text-sm ${strong ? 'font-semibold text-ink-950' : 'text-ink-800'}`}>
      <input ref={ref} type="checkbox" className="h-4 w-4 accent-[var(--color-brand)]" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  )
}

function PermissionPicker({ allowed, value, onChange }) {
  const groups = PERMISSION_GROUPS
    .map((group) => ({ ...group, keys: group.keys.filter((k) => allowed.includes(k)) }))
    .filter((group) => group.keys.length)
  const allKeys = groups.flatMap((g) => g.keys)
  const selectedCount = allKeys.filter((k) => value.includes(k)).length

  const setGroup = (keys, on) => {
    const rest = value.filter((k) => !keys.includes(k))
    onChange(on ? [...rest, ...keys] : rest)
  }

  return (
    <div className="grid gap-4">
      <div className="bg-card flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line px-4 py-3">
        <div>
          <p className="text-sm font-semibold text-ink-950">Permissions</p>
          <p className="text-xs text-ink-600">{selectedCount} of {allKeys.length} allowed</p>
        </div>
        <div className="flex gap-2">
          <Button size="sm" variant="secondary" onClick={() => onChange([...allKeys])} disabled={selectedCount === allKeys.length}>Allow all</Button>
          <Button size="sm" variant="ghost" onClick={() => onChange([])} disabled={!selectedCount}>Clear all</Button>
        </div>
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        {groups.map((group) => {
          const picked = group.keys.filter((k) => value.includes(k)).length
          const all = picked === group.keys.length
          return (
            <fieldset key={group.label} className="bg-card rounded-xl border border-line p-4">
              <div className="mb-3 flex items-center justify-between gap-2 border-b border-line pb-2.5">
                <legend className="float-left text-xs font-semibold uppercase tracking-[0.14em] text-ink-600">{group.label}</legend>
                <PermissionSwitch
                  strong
                  checked={all}
                  indeterminate={picked > 0}
                  onChange={(on) => setGroup(group.keys, on)}
                  label={<span className="text-xs">{all ? 'All allowed' : `Allow all (${picked}/${group.keys.length})`}</span>}
                />
              </div>
              <div className="grid gap-2">
                {group.keys.map((key) => (
                  <PermissionSwitch
                    key={key}
                    checked={value.includes(key)}
                    onChange={(on) => onChange(on ? [...value, key] : value.filter((k) => k !== key))}
                    label={PERMISSION_LABELS[key] || key}
                  />
                ))}
              </div>
            </fieldset>
          )
        })}
      </div>
    </div>
  )
}

// 9000043210 -> 919000043210; null for a placeholder or invalid number.
const whatsappNumber = (phone) => {
  const d = String(phone || '').replace(/\D/g, '')
  if (d.length === 10 && /^[6-9]/.test(d)) return `91${d}`
  if (d.length === 12 && d.startsWith('91')) return d
  return null
}

export function ManagerListPage() {
  const qc = useQueryClient()
  const query = useQuery({ queryKey: ['managers', 'cards'], queryFn: managerApi.cards, refetchOnMount: 'always' })
  const managers = asArray(query.data?.managers)
  const invitations = asArray(query.data?.invitations)
  const user = useAuthStore((s) => s.user)
  const [shared, setShared] = useState(null)
  const [search, setSearch] = useKept('search', '')
  const q = search.trim().toLowerCase()
  const shown = managers.filter((m) => !q || [m.name, m.phone, m.email, ...m.properties.map((p) => p.name)].join(' ').toLowerCase().includes(q))
  const resend = useMutation({
    mutationFn: (id) => managerApi.resendInvitation(id),
    onSuccess: (data) => { setShared(data); qc.invalidateQueries({ queryKey: ['managers'] }) },
    onError: (e) => toast.error(e.message),
  })
  const cancel = useMutation({
    mutationFn: (id) => managerApi.cancelInvitation(id),
    onSuccess: () => { toast.success('Invitation cancelled.'); qc.invalidateQueries({ queryKey: ['managers'] }) },
    onError: (e) => toast.error(e.message),
  })

  return (
    <div>
      <PageHeader
        title="Managers"
        description="People who run your properties day to day. Open a manager to see their work and change what they can do."
        actions={<Link to="/managers/new"><Button><Plus size={16} aria-hidden="true" /> Add manager</Button></Link>}
      />
      <div className="mb-4 max-w-sm"><Input type="search" placeholder="Search name, phone or property…" aria-label="Search managers" value={search} onChange={(e) => setSearch(e.target.value)} /></div>
      {query.isLoading ? <TableSkeleton rows={4} /> : null}
      {query.isError ? <ErrorState message={query.error.message} onRetry={query.refetch} /> : null}
      {query.data && !shown.length ? <EmptyState title="No managers found" description="Add a manager to give someone access to one of your properties." action={<Link to="/managers/new"><Button><Plus size={16} aria-hidden="true" /> Add manager</Button></Link>} /> : null}
      <CardGrid>
        {shown.map((m) => (
          <li key={m._id}>
            <ProfileCard to={`/managers/${m._id}`} label={`Open ${m.name}`} footer={<ContactButtons phone={m.phone} />}>
              <div className="flex gap-3">
                <Avatar name={m.name} />
                <div className="min-w-0 flex-1">
                  <h3 className="truncate font-display text-lg font-bold text-ink-950">{m.name}</h3>
                  <p className="truncate text-sm text-ink-600">{m.phone}</p>
                  <p className="truncate text-xs text-ink-500">{m.email || 'No e-mail'}</p>
                  <div className="mt-1"><Badge tone={m.status === 'ACTIVE' ? 'success' : 'warning'}>{m.status === 'ACTIVE' ? 'Active' : 'Suspended'}</Badge></div>
                </div>
              </div>
              <p className="truncate text-sm font-semibold text-ink-950">{m.properties.length ? m.properties.map((p) => p.name).join(', ') : 'No property yet'}</p>
              <dl className="grid grid-cols-3 gap-3">
                <Figure label="Residents">{m.looksAfter.residents}</Figure>
                <Figure label="Free beds">{m.looksAfter.vacant}</Figure>
                <Figure label="Complaints">{m.looksAfter.openComplaints}</Figure>
                <Figure label="Collected"><span className="text-success">{formatINR(m.looksAfter.collection)}</span></Figure>
                <Figure label="Dues"><span className={m.looksAfter.dues ? 'text-danger' : ''}>{formatINR(m.looksAfter.dues)}</span></Figure>
                <Figure label="Access">{m.permissionCount} rights</Figure>
              </dl>
              <p className="border-t border-line pt-3 text-xs text-ink-600">This month: {m.thisMonth.verifiedCount} payments verified · {m.thisMonth.bookings} bookings · {formatINR(m.thisMonth.expenses)} spent</p>
            </ProfileCard>
          </li>
        ))}
      </CardGrid>

      {invitations.length ? (
        <div className="mt-8">
          <h2 className="mb-1 font-display text-xl">Waiting to join</h2>
          <p className="mb-3 text-sm text-ink-600">Invited, but they have not set up their account yet. Send the link again if it was lost or has run out.</p>
          <Card className="divide-y divide-line">
            {invitations.map((i) => (
              <div key={i._id} className="flex flex-wrap items-center justify-between gap-3 p-4 text-sm">
                <div>
                  <p className="flex items-center gap-2 font-medium">{i.managerName} {i.expired ? <Badge tone="warning">Link expired</Badge> : null}</p>
                  <p className="text-xs text-ink-600">{i.phone} · {i.property?.name} · {i.expired ? `expired ${formatDate(i.expiresAt)}` : `link works until ${formatDate(i.expiresAt)}`}</p>
                </div>
                <div className="flex gap-2">
                  <Button size="sm" loading={resend.isPending && resend.variables === i._id} onClick={() => resend.mutate(i._id)}>Send invite link</Button>
                  <Button size="sm" variant="ghost" loading={cancel.isPending && cancel.variables === i._id} onClick={() => cancel.mutate(i._id)}>Cancel</Button>
                </div>
              </div>
            ))}
          </Card>
        </div>
      ) : null}

      <Modal open={Boolean(shared)} onClose={() => setShared(null)} title={`Invite ${shared?.manager?.name || ''}`}>
        {shared ? <InviteShare link={shared.invitationLink} name={shared.manager?.name} phone={shared.manager?.phone} role="a property manager" property={shared.property?.name} inviter={user?.name} /> : null}
        <p className="mt-3 text-xs text-ink-600">This is a new link. Any link sent before no longer works.</p>
        <div className="mt-4 flex justify-end"><Button onClick={() => setShared(null)}>Done</Button></div>
      </Modal>
    </div>
  )
}

export function ManagerInvitePage() {
  const user = useAuthStore((s) => s.user)
  const properties = useQuery({ queryKey: ['properties'], queryFn: propertyApi.list })
  const qc = useQueryClient()
  const [form, setForm] = useState({ managerName: '', phone: '', email: '', propertyId: '', permissions: [] })
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')
  const mutation = useMutation({
    mutationFn: () => managerApi.invite(form),
    onSuccess: (data) => { setResult(data); toast.success('Manager invitation created.'); qc.invalidateQueries({ queryKey: ['managers'] }) },
    onError: (e) => setError(e.message),
  })
  const propertyName = result?.property?.name || asArray(properties.data).find((p) => p._id === form.propertyId)?.name

  return (
    <div className="max-w-3xl">
      <PageHeader title="Add manager" description="They get a one-time link to set their password. Send it on WhatsApp." actions={<Link to="/managers"><Button variant="secondary">Back to managers</Button></Link>} />
      <Card className="p-6">
        <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); setError(''); mutation.mutate() }}>
          <Field label="Name" required><Input value={form.managerName} onChange={(e) => setForm({ ...form, managerName: e.target.value })} /></Field>
          <Field label="Phone" required><Input value={form.phone} inputMode="tel" onChange={(e) => setForm({ ...form, phone: e.target.value })} /></Field>
          <Field label="Email"><Input value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></Field>
          <Field label="Property" required>
            <Select value={form.propertyId} onChange={(e) => setForm({ ...form, propertyId: e.target.value })}>
              <option value="">Select</option>
              {asArray(properties.data).map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}
            </Select>
          </Field>
          <PermissionPicker allowed={MANAGER_ALLOWED_PERMISSIONS} value={form.permissions} onChange={(permissions) => setForm({ ...form, permissions })} />
          {error ? <p className="text-sm text-danger">{error}</p> : null}
          <Button type="submit" loading={mutation.isPending} disabled={!form.managerName || !form.phone || !form.propertyId || !form.permissions.length}>Create invitation</Button>
        </form>
        {result?.invitationLink ? (
          <InviteShare link={result.invitationLink} name={result.manager?.name || form.managerName} phone={result.manager?.phone || form.phone} role="a property manager" property={propertyName} inviter={user?.name} />
        ) : null}
      </Card>
    </div>
  )
}

export function ManagerDetailPage() {
  const { id } = useParams()
  const qc = useQueryClient()
  const properties = useQuery({ queryKey: ['properties'], queryFn: propertyApi.list })
  const query = useQuery({ queryKey: ['manager', id], queryFn: () => managerApi.get(id) })
  const m = query.data
  const [profile, setProfile] = useState(null)
  const [drafts, setDrafts] = useState({})
  const [addOpen, setAddOpen] = useState(false)
  const [actionsOpen, setActionsOpen] = useState(false)
  const [add, setAdd] = useState({ propertyId: '', permissions: [] })

  useEffect(() => {
    if (!m) return
    setProfile({ name: m.name, phone: m.phone, email: m.email || '' })
    setDrafts(Object.fromEntries(m.properties.map((p) => [p._id, p.permissions])))
  }, [m])

  const refresh = () => { qc.invalidateQueries({ queryKey: ['manager', id] }); qc.invalidateQueries({ queryKey: ['managers'] }) }
  const fail = (e) => toast.error(e.message)

  const saveProfile = useMutation({
    mutationFn: () => managerApi.update(id, { name: profile.name, phone: profile.phone, ...(profile.email ? { email: profile.email } : {}) }),
    onSuccess: () => { toast.success('Details saved.'); refresh() }, onError: fail,
  })
  const setStatus = useMutation({
    mutationFn: (status) => managerApi.setStatus(id, status),
    onSuccess: (_d, status) => { toast.success(status === 'SUSPENDED' ? 'Manager suspended. They can no longer sign in.' : 'Manager reactivated.'); refresh() }, onError: fail,
  })
  const savePerms = useMutation({
    mutationFn: (propertyId) => managerApi.updatePermissions(id, propertyId, { permissions: drafts[propertyId] }),
    onSuccess: () => { toast.success('Permissions saved.'); refresh() }, onError: fail,
  })
  const remove = useMutation({
    mutationFn: (propertyId) => managerApi.unassign(id, propertyId),
    onSuccess: () => { toast.success('Removed from the property.'); refresh() }, onError: fail,
  })
  const assign = useMutation({
    mutationFn: () => managerApi.assign(id, add),
    onSuccess: () => { toast.success('Property assigned.'); setAddOpen(false); setAdd({ propertyId: '', permissions: [] }); refresh() }, onError: fail,
  })

  if (query.isLoading) return <p className="text-sm text-ink-600">Loading…</p>
  if (query.error) return <p className="text-sm text-danger">{query.error.message}</p>
  if (!profile) return null

  const free = asArray(properties.data).filter((p) => !m.properties.some((a) => a._id === p._id))

  return (
    <div className="grid max-w-4xl grid-cols-1 gap-5">
      <PageHeader
        title={m.name}
        description={`Manager · last signed in ${m.lastLoginAt ? formatDate(m.lastLoginAt) : 'never'}`}
        actions={
          <>
            {/* Mobile: single compact row + bottom sheet */}
            <div className="flex w-full items-center gap-2 sm:hidden">
              <a
                href={`https://wa.me/${whatsappNumber(m.phone) || ''}?text=${encodeURIComponent(`Hi ${m.name}, you can sign in to Livana Living here: ${window.location.origin}/login`)}`}
                target="_blank"
                rel="noreferrer"
                className="flex-1"
              >
                <Button size="sm" variant="secondary" className="w-full"><MessageCircle size={15} /> WhatsApp</Button>
              </a>
              <Button size="sm" onClick={() => setActionsOpen(true)}>
                <MoreHorizontal size={16} /> Actions
              </Button>
            </div>
            {/* Desktop / Tablet */}
            <div className="hidden flex-wrap gap-2 sm:flex">
              <Link to="/managers"><Button variant="secondary">All managers</Button></Link>
              <a href={`https://wa.me/${whatsappNumber(m.phone) || ''}?text=${encodeURIComponent(`Hi ${m.name}, you can sign in to Livana Living here: ${window.location.origin}/login`)}`} target="_blank" rel="noreferrer">
                <Button variant="secondary">Message on WhatsApp</Button>
              </a>
              <ReinviteButton send={() => managerApi.reinvite(id)} name={m.name} phone={m.phone} role="a property manager" property={m.properties?.[0]?.name} inviter={useAuthStore.getState().user?.name} />
              <Button variant={m.status === 'ACTIVE' ? 'danger' : 'primary'} loading={setStatus.isPending} onClick={() => setStatus.mutate(m.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE')}>
                {m.status === 'ACTIVE' ? 'Suspend' : 'Reactivate'}
              </Button>
            </div>
          </>
        }
      />
      {m.status !== 'ACTIVE' ? <p className="rounded-xl bg-warning-bg px-4 py-3 text-sm text-warning">This manager is suspended and cannot sign in.</p> : null}

      <ManagerWork id={id} />

      <Card className="p-6">
        <h2 className="mb-4 font-display text-xl">Details</h2>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Name"><Input value={profile.name} onChange={(e) => setProfile({ ...profile, name: e.target.value })} /></Field>
          <Field label="Phone"><Input value={profile.phone} inputMode="tel" onChange={(e) => setProfile({ ...profile, phone: e.target.value })} /></Field>
          <Field label="E-mail"><Input value={profile.email} onChange={(e) => setProfile({ ...profile, email: e.target.value })} /></Field>
        </div>
        <Button className="mt-4" loading={saveProfile.isPending} disabled={profile.name.trim().length < 2 || profile.phone.trim().length < 10} onClick={() => saveProfile.mutate()}>Save details</Button>
      </Card>

      <div className="flex items-center justify-between">
        <h2 className="font-display text-xl">Properties and access</h2>
        <Button size="sm" variant="secondary" disabled={!free.length} onClick={() => setAddOpen(true)}>Assign another property</Button>
      </div>
      {!m.properties.length ? <p className="text-sm text-ink-600">Not assigned to any property.</p> : null}
      {m.properties.map((p) => (
        <Card key={p._id} className="p-6">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <h3 className="font-display text-lg">{p.name}</h3>
            <div className="flex gap-2">
              <Button size="sm" variant="ghost" loading={remove.isPending && remove.variables === p._id} onClick={() => remove.mutate(p._id)}>Remove from property</Button>
              <Button size="sm" loading={savePerms.isPending && savePerms.variables === p._id} disabled={!(drafts[p._id] || []).length} onClick={() => savePerms.mutate(p._id)}>Save permissions</Button>
            </div>
          </div>
          <PermissionPicker allowed={MANAGER_ALLOWED_PERMISSIONS} value={drafts[p._id] || []} onChange={(permissions) => setDrafts({ ...drafts, [p._id]: permissions })} />
        </Card>
      ))}

      <Modal open={actionsOpen} title={m.name} onClose={() => setActionsOpen(false)}>
        <div className="grid gap-2.5">
          <Link to="/managers" onClick={() => setActionsOpen(false)} className="pressable flex items-center gap-3 rounded-2xl border border-line bg-paper/50 p-3.5 hover:border-brand/40">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-ink-100 text-ink-800"><Users size={18} /></span>
            <span>
              <span className="block text-sm font-semibold text-ink-950">All managers</span>
              <span className="block text-xs text-ink-600">Back to managers list</span>
            </span>
          </Link>
          <div className="rounded-2xl border border-line bg-paper/50 p-3.5">
            <p className="mb-2 text-xs font-semibold text-ink-600">Re-send app sign-in link</p>
            <ReinviteButton send={() => managerApi.reinvite(id)} name={m.name} phone={m.phone} role="a property manager" property={m.properties?.[0]?.name} inviter={useAuthStore.getState().user?.name} />
          </div>
          <button
            type="button"
            disabled={setStatus.isPending}
            onClick={() => { setActionsOpen(false); setStatus.mutate(m.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE') }}
            className={`pressable flex items-center gap-3 rounded-2xl border p-3.5 text-left ${m.status === 'ACTIVE' ? 'border-danger/30 bg-danger-bg/60 hover:border-danger' : 'border-brand/30 bg-brand-soft/60 hover:border-brand'}`}
          >
            <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${m.status === 'ACTIVE' ? 'bg-danger text-white' : 'bg-brand text-white'}`}>
              {m.status === 'ACTIVE' ? <ShieldAlert size={18} /> : <ShieldCheck size={18} />}
            </span>
            <span>
              <span className={`block text-sm font-semibold ${m.status === 'ACTIVE' ? 'text-danger' : 'text-brand'}`}>{m.status === 'ACTIVE' ? 'Suspend manager' : 'Reactivate manager'}</span>
              <span className="block text-xs text-ink-600">{m.status === 'ACTIVE' ? 'Temporarily block sign-in access' : 'Allow sign-in again'}</span>
            </span>
          </button>
        </div>
      </Modal>
      <Modal open={addOpen} onClose={() => setAddOpen(false)} title="Assign another property" wide>
        <div className="grid gap-4">
          <Field label="Property" required>
            <Select value={add.propertyId} onChange={(e) => setAdd({ ...add, propertyId: e.target.value })}>
              <option value="">Select</option>
              {free.map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}
            </Select>
          </Field>
          <PermissionPicker allowed={MANAGER_ALLOWED_PERMISSIONS} value={add.permissions} onChange={(permissions) => setAdd({ ...add, permissions })} />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setAddOpen(false)}>Cancel</Button>
            <Button loading={assign.isPending} disabled={!add.propertyId || !add.permissions.length} onClick={() => assign.mutate()}>Assign</Button>
          </div>
        </div>
      </Modal>
    </div>
  )
}

const KIND = { PAYMENT: [IndianRupee, 'green'], EXPENSE: [ReceiptText, 'purple'], BOOKING: [CalendarCheck, 'blue'] }

// What this manager looks after and what they did lately.
function ManagerWork({ id }) {
  const cards = useQuery({ queryKey: ['managers', 'cards'], queryFn: managerApi.cards })
  const activity = useQuery({ queryKey: ['manager', id, 'activity'], queryFn: () => managerApi.activity(id) })
  const m = asArray(cards.data?.managers).find((row) => row._id === id)
  if (!m) return null
  return (
    <>
      <Card className="flex flex-wrap items-center gap-4 p-5">
        <Avatar name={m.name} className="!h-20 !w-20 !text-2xl" />
        <div className="min-w-0 flex-1 basis-52">
          <p className="font-display text-xl font-bold text-ink-950">{m.name}</p>
          <p className="text-sm text-ink-600">{[m.phone, m.email].filter(Boolean).join(' · ')}</p>
          <p className="text-sm text-ink-600">{m.properties.map((p) => p.name).join(', ') || 'No property yet'}</p>
        </div>
        <ContactButtons phone={m.phone} />
      </Card>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat icon={Users} tone="blue" label="Residents" value={m.looksAfter.residents} hint={`${m.looksAfter.vacant} beds free`} />
        <Stat icon={IndianRupee} tone="green" label="Verified by them" value={formatINR(m.thisMonth.verified)} hint={`${m.thisMonth.verifiedCount} payments this month`} />
        <Stat icon={ReceiptText} tone="purple" label="Spent by them" value={formatINR(m.thisMonth.expenses)} hint="This month" />
        <Stat icon={CalendarCheck} tone="orange" label="Bookings" value={m.thisMonth.bookings} hint={`${m.thisMonth.moveIns} moved in this month`} />
      </div>
      <Panel title="Recent work">
        {asArray(activity.data?.items).length ? (
          <ul>{asArray(activity.data.items).map((item) => <Line key={`${item.kind}-${item._id}`} to={item.to} icon={KIND[item.kind][0]} tone={KIND[item.kind][1]} title={item.title} sub={[formatDate(item.at), item.note].filter(Boolean).join(' · ')} value={item.amount != null ? formatINR(item.amount) : undefined} />)}</ul>
        ) : <Empty>Nothing recorded by this manager yet.</Empty>}
      </Panel>
    </>
  )
}

export function StaffListPage() {
  const propertyId = usePropertyStore((s) => s.currentPropertyId)
  const [status, setStatus] = useState('ACTIVE')
  const [page, setPage] = useState(1)
  const query = useQuery({
    queryKey: ['staff', { propertyId, status, page }],
    queryFn: () => staffApi.list({ status, page, limit: 20, ...(propertyId ? { propertyId } : {}) }),
  })
  const rows = asArray(query.data, 'staff')
  const pagination = query.data?.pagination
  return (
    <div>
      <PageHeader title="Staff" actions={<Link to="/staff/new"><Button>Invite staff</Button></Link>} />
      <Select className="mb-4 max-w-xs" value={status} onChange={(e) => setStatus(e.target.value)}>
        {['ACTIVE','SUSPENDED','REMOVED','ALL'].map((s) => <option key={s}>{s}</option>)}
      </Select>
      <DataTable
        loading={query.isLoading}
        error={query.error}
        rows={rows}
        rowTo={(s) => `/staff/${s._id}`}
        emptyTitle="No staff yet"
        columns={[
          { key: 'name', header: 'Name', render: (s) => s.staff?.name || s.staffName },
          { key: 'designation', header: 'Designation' },
          { key: 'property', header: 'Property', render: (s) => nameOf(s.property) },
          { key: 'status', header: 'Status', render: (s) => <StatusBadge status={s.status} /> },
        ]}
      />
      {pagination?.totalPages > 1 ? (
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="secondary" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Previous</Button>
          <Button variant="secondary" disabled={page >= pagination.totalPages} onClick={() => setPage((p) => p + 1)}>Next</Button>
        </div>
      ) : null}
    </div>
  )
}

export function StaffFormPage() {
  const authUser = useAuthStore((s) => s.user)
  const properties = useQuery({ queryKey: ['properties'], queryFn: propertyApi.list })
  const [form, setForm] = useState({
    propertyId: '',
    staffName: '',
    phone: '',
    email: '',
    designation: '',
    permissions: [],
    joiningDate: '',
    notes: '',
  })
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')
  const mutation = useMutation({
    mutationFn: () =>
      staffApi.create({
        ...form,
        email: form.email || undefined,
        joiningDate: form.joiningDate || undefined,
      }),
    onSuccess: (data) => {
      setResult(data)
      toast.success('Staff invitation created.')
    },
    onError: (e) => setError(e.message),
  })
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="Invite staff" />
      <Card className="p-6">
        <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); mutation.mutate() }}>
          <Field label="Property" required>
            <Select value={form.propertyId} onChange={(e) => setForm({ ...form, propertyId: e.target.value })}>
              <option value="">Select</option>
              {asArray(properties.data).map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}
            </Select>
          </Field>
          <Field label="Name" required><Input value={form.staffName} onChange={(e) => setForm({ ...form, staffName: e.target.value })} /></Field>
          <Field label="Phone" required><Input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></Field>
          <Field label="Email"><Input value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></Field>
          <Field label="Designation" required><Input value={form.designation} onChange={(e) => setForm({ ...form, designation: e.target.value })} /></Field>
          <Field label="Joining date"><DateInput value={form.joiningDate} onChange={(e) => setForm({ ...form, joiningDate: e.target.value })} /></Field>
          <Field label="Notes"><Textarea value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></Field>
          <PermissionPicker allowed={STAFF_ALLOWED_PERMISSIONS} value={form.permissions} onChange={(permissions) => setForm({ ...form, permissions })} />
          {error ? <p className="text-sm text-danger">{error}</p> : null}
          <Button type="submit" loading={mutation.isPending}>Create invitation</Button>
        </form>
        {result?.invitationLink ? (
          <InviteShare link={result.invitationLink} name={result.staff?.name || form.staffName} phone={result.staff?.phone || form.phone} role="a staff member" property={result.property?.name} inviter={authUser?.name} />
        ) : null}
      </Card>
    </div>
  )
}

export function StaffDetailPage() {
  const { staffId } = useParams()
  const query = useQuery({ queryKey: ['staff', staffId], queryFn: () => staffApi.get(staffId) })
  const s = query.data?.staff || query.data
  const [designation, setDesignation] = useState('')
  const [permissions, setPermissions] = useState([])
  const [statusOpen, setStatusOpen] = useState(false)
  const [nextStatus, setNextStatus] = useState('SUSPENDED')
  useEffect(() => {
    if (!s) return
    setDesignation(s.designation || '')
    setPermissions(s.permissions || [])
  }, [s])
  const save = useMutation({
    mutationFn: () => staffApi.update(staffId, { designation, permissions }),
    onSuccess: () => toast.success('Staff updated.'),
    onError: (e) => toast.error(e.message),
  })
  const status = useMutation({
    mutationFn: () => staffApi.updateStatus(staffId, { status: nextStatus }),
    onSuccess: () => { toast.success('Status updated.'); setStatusOpen(false) },
    onError: (e) => toast.error(e.message),
  })
  return (
    <div className="max-w-3xl">
      <PageHeader title={s?.staff?.name || s?.staffName || 'Staff'} description={nameOf(s?.property)} />
      <Card className="grid gap-4 p-6">
        <p>{s?.staff?.phone || s?.phone} · {s?.staff?.email}</p>
        <StatusBadge status={s?.status} />
        <Field label="Designation"><Input value={designation} onChange={(e) => setDesignation(e.target.value)} /></Field>
        <PermissionPicker allowed={STAFF_ALLOWED_PERMISSIONS} value={permissions} onChange={setPermissions} />
        <div className="flex gap-2">
          <Button onClick={() => save.mutate()} loading={save.isPending}>Save</Button>
          <Button variant="secondary" onClick={() => setStatusOpen(true)}>Change status</Button>
          <ReinviteButton send={() => staffApi.reinvite(staffId)} name={s?.staff?.name || s?.staffName} phone={s?.staff?.phone || s?.phone} role="a staff member" property={nameOf(s?.property)} inviter={useAuthStore.getState().user?.name} />
        </div>
      </Card>
      <ConfirmDialog
        open={statusOpen}
        title="Change staff status?"
        description={
          <span className="grid gap-3">
            <span>Suspended or removed staff lose property access according to the backend.</span>
            <select
              className="h-11 w-full rounded-lg border border-line bg-card px-3"
              value={nextStatus}
              onChange={(e) => setNextStatus(e.target.value)}
            >
              {['ACTIVE', 'SUSPENDED', 'REMOVED'].map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </span>
        }
        onClose={() => setStatusOpen(false)}
        onConfirm={() => status.mutate()}
      />
    </div>
  )
}
