import { Plus } from 'lucide-react'
import { useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { announcementApi, complaintApi, notificationApi, propertyApi, tenantApi } from '../../services/apis'
import { Button, Card, Field, FilterPills, Input, PageHeader, Select, StatusBadge, Textarea } from '../../components/ui'
import { DataTable } from '../../components/tables/DataTable'
import { ConfirmDialog } from '../../components/modals/Modal'
import { toast } from '../../store/toastStore'
import { formatDate, formatDateTime } from '../../utils/format'
import { asArray } from '../../utils/collections'
import { usePropertyStore } from '../../store/propertyStore'
import { can } from '../../config/authz'
import { PERMISSIONS } from '../../config/permissions'
import { useAuthStore } from '../../store/authStore'
import { COMPLAINT_CATS, PRIORITIES, say } from './ComplaintPages'

export function ComplaintFormPage() {
  const navigate = useNavigate()
  const currentPropertyId = usePropertyStore((s) => s.currentPropertyId)
  const properties = useQuery({ queryKey: ['properties'], queryFn: propertyApi.list })
  const propertyList = asArray(properties.data)
  const [form, setForm] = useState({ propertyId: '', tenantId: '', title: '', description: '', category: 'MAINTENANCE', priority: 'MEDIUM' })
  const effectivePropertyId = form.propertyId || currentPropertyId || (propertyList.length === 1 ? propertyList[0]._id : '')
  const tenants = useQuery({
    queryKey: ['tenants', { propertyId: effectivePropertyId }],
    queryFn: () => tenantApi.list({ propertyId: effectivePropertyId, status: 'ALL' }),
    enabled: Boolean(effectivePropertyId),
  })
  const [error, setError] = useState('')
  const mutation = useMutation({
    mutationFn: () => complaintApi.create({ ...form, tenantId: form.tenantId || undefined, propertyId: effectivePropertyId || undefined }),
    onSuccess: (c) => { toast.success('Complaint created successfully.'); navigate(`/complaints/${c._id}`) },
    onError: (e) => setError(e.message),
  })
  return (
    <div className="mx-auto max-w-xl">
      <PageHeader title="Create complaint" description="Log an issue for a room or resident." />
      <Card className="p-5 sm:p-6">
        <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); mutation.mutate() }}>
          <Field label="Property">
            <Select value={effectivePropertyId} onChange={(e) => setForm({ ...form, propertyId: e.target.value, tenantId: '' })}>
              <option value="">Select property…</option>
              {propertyList.map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}
            </Select>
          </Field>
          <Field label="Resident (optional)">
            <Select value={form.tenantId} onChange={(e) => setForm({ ...form, tenantId: e.target.value })}>
              <option value="">Nobody: it is about the building</option>
              {asArray(tenants.data).map((t) => <option key={t._id} value={t._id}>{t.name}</option>)}
            </Select>
          </Field>
          <Field label="Title" required><Input placeholder="e.g. Fan not working in Room 204" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} required /></Field>
          <Field label="Description" required><Textarea placeholder="What needs to be fixed?" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} required /></Field>
          <Field label="Category">
            <FilterPills label="Complaint category" options={COMPLAINT_CATS.map((c) => ({ value: c, label: say(c) }))} value={form.category} onChange={(v) => setForm({ ...form, category: v })} />
          </Field>
          <Field label="Priority">
            <FilterPills label="Priority" options={PRIORITIES.map((c) => ({ value: c, label: say(c) }))} value={form.priority} onChange={(v) => setForm({ ...form, priority: v })} />
          </Field>
          {error ? <p className="text-sm text-danger" role="alert">{error}</p> : null}
          <Button type="submit" size="lg" loading={mutation.isPending}>Create complaint</Button>
        </form>
      </Card>
    </div>
  )
}

const AUDIENCE = { ALL_TENANTS: 'All residents', PROPERTY_TENANTS: 'Residents of the property', SPECIFIC_TENANT: 'One resident', STAFF: 'Staff', MANAGERS: 'Managers' }
const words = (value) => String(value || '').replaceAll('_', ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase())

export function AnnouncementListPage() {
  const user = useAuthStore((s) => s.user)
  const propertyId = usePropertyStore((s) => s.currentPropertyId)
  const query = useQuery({
    queryKey: ['announcements', propertyId],
    queryFn: () => announcementApi.list(propertyId ? { propertyId } : {}),
  })
  return (
    <div>
      <PageHeader
        title="Announcements"
        actions={can(user, PERMISSIONS.SEND_ANNOUNCEMENT) ? <Link to="/announcements/new"><Button><Plus size={16} aria-hidden="true" /> New announcement</Button></Link> : null}
      />
      <DataTable
        loading={query.isLoading}
        error={query.error}
        rows={query.data || []}
        rowTo={(a) => `/announcements/${a._id}`}
        emptyTitle="No announcements"
        columns={[
          { key: 'title', header: 'Title' },
          { key: 'type', header: 'Type', render: (a) => words(a.type) },
          { key: 'audience', header: 'Audience', render: (a) => AUDIENCE[a.audience] || words(a.audience) },
          { key: 'status', header: 'Status', render: (a) => <StatusBadge status={a.status} /> },
          { key: 'createdAt', header: 'Created', render: (a) => formatDate(a.createdAt) },
        ]}
      />
    </div>
  )
}

export function AnnouncementFormPage() {
  const navigate = useNavigate()
  const properties = useQuery({ queryKey: ['properties'], queryFn: propertyApi.list })
  const [form, setForm] = useState({
    propertyId: '',
    title: '',
    message: '',
    type: 'GENERAL',
    priority: 'MEDIUM',
    audience: 'PROPERTY_TENANTS',
    targetTenantId: '',
    expiresAt: '',
  })
  const tenants = useQuery({
    queryKey: ['tenants', { propertyId: form.propertyId }],
    queryFn: () => tenantApi.list({ propertyId: form.propertyId, status: 'ACTIVE' }),
    enabled: form.audience === 'SPECIFIC_TENANT' && Boolean(form.propertyId),
  })
  const [error, setError] = useState('')
  const mutation = useMutation({
    mutationFn: () => {
      const body = {
        propertyId: form.propertyId,
        title: form.title,
        message: form.message,
        type: form.type,
        priority: form.priority,
        audience: form.audience,
        targetTenantId: form.audience === 'SPECIFIC_TENANT' ? form.targetTenantId : undefined,
        expiresAt: form.expiresAt ? new Date(form.expiresAt).toISOString() : undefined,
      }
      return announcementApi.create(body)
    },
    onSuccess: (a) => { toast.success('Announcement created.'); navigate(`/announcements/${a._id}`) },
    onError: (e) => setError(e.message),
  })
  return (
    <div className="mx-auto max-w-xl">
      <PageHeader title="Create announcement" />
      <Card className="p-6">
        <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); mutation.mutate() }}>
          <Field label="Property" required>
            <Select value={form.propertyId} onChange={(e) => setForm({ ...form, propertyId: e.target.value })}>
              <option value="">Select</option>
              {asArray(properties.data).map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}
            </Select>
          </Field>
          <Field label="Title"><Input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></Field>
          <Field label="Message"><Textarea value={form.message} onChange={(e) => setForm({ ...form, message: e.target.value })} /></Field>
          <Field label="Type">
            <Select value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })}>
              {['GENERAL','MAINTENANCE','PAYMENT','FOOD','RULES','EMERGENCY','EVENT','OTHER'].map((t) => <option key={t} value={t}>{words(t)}</option>)}
            </Select>
          </Field>
          <Field label="Audience">
            <Select value={form.audience} onChange={(e) => setForm({ ...form, audience: e.target.value })}>
              {['ALL_TENANTS','PROPERTY_TENANTS','SPECIFIC_TENANT','STAFF','MANAGERS'].map((t) => <option key={t} value={t}>{AUDIENCE[t]}</option>)}
            </Select>
          </Field>
          {form.audience === 'SPECIFIC_TENANT' ? (
            <Field label="Tenant">
              <Select value={form.targetTenantId} onChange={(e) => setForm({ ...form, targetTenantId: e.target.value })}>
                <option value="">Select</option>
                {asArray(tenants.data).map((t) => <option key={t._id} value={t._id}>{t.name}</option>)}
              </Select>
            </Field>
          ) : null}
          <Field label="Expires">
            <Input type="datetime-local" value={form.expiresAt} onChange={(e) => setForm({ ...form, expiresAt: e.target.value })} />
          </Field>
          {error ? <p className="text-sm text-danger">{error}</p> : null}
          <Button type="submit" loading={mutation.isPending}>Create</Button>
        </form>
      </Card>
    </div>
  )
}

export function AnnouncementDetailPage() {
  const { announcementId } = useParams()
  const qc = useQueryClient()
  const [del, setDel] = useState(false)
  const query = useQuery({ queryKey: ['announcement', announcementId], queryFn: () => announcementApi.get(announcementId) })
  const a = query.data
  return (
    <div className="max-w-2xl">
      <PageHeader
        title={a?.title || 'Announcement'}
        actions={
          <div className="flex w-full items-center gap-2 sm:w-auto">
            {a?.status === 'DRAFT' ? (
              <Button size="sm" className="flex-1 sm:flex-none" onClick={() => announcementApi.publish(announcementId, {}).then(() => { toast.success('Published.'); qc.invalidateQueries({ queryKey: ['announcement', announcementId] }) })}>Publish</Button>
            ) : null}
            {a?.status === 'PUBLISHED' ? (
              <Button size="sm" variant="secondary" className="flex-1 sm:flex-none" onClick={() => announcementApi.cancel(announcementId, {}).then(() => toast.success('Cancelled.'))}>Cancel</Button>
            ) : null}
            <Button size="sm" variant="danger" onClick={() => setDel(true)}>Delete</Button>
          </div>
        }
      />
      <Card className="p-6">
        <div className="flex gap-2"><StatusBadge status={a?.status} /><StatusBadge status={a?.priority} /></div>
        <p className="mt-4 whitespace-pre-wrap text-ink-800">{a?.message}</p>
        <p className="mt-4 text-sm text-ink-400">{AUDIENCE[a?.audience] || ''} · {formatDateTime(a?.createdAt)}</p>
      </Card>
      <ConfirmDialog open={del} title="Delete announcement?" description="This removes the announcement." danger onClose={() => setDel(false)} onConfirm={() => announcementApi.remove(announcementId).then(() => toast.success('Deleted.'))} />
    </div>
  )
}

export function NotificationPage() {
  const { pathname } = useLocation()
  const [filter, setFilter] = useKept('filter', '')
  const query = useQuery({
    queryKey: ['notifications', filter],
    queryFn: () => notificationApi.list(filter ? { isRead: filter } : {}),
  })
  const items = asArray(query.data, 'notifications')
  return (
    <div>
      <PageHeader
        title="Notifications"
        actions={<Button variant="secondary" onClick={() => notificationApi.markAll().then(() => { toast.success('All marked read.'); query.refetch() })}>Mark all read</Button>}
      />
      <Select className="mb-4 max-w-xs" value={filter} onChange={(e) => setFilter(e.target.value)}>
        <option value="">All</option>
        <option value="false">Unread</option>
        <option value="true">Read</option>
      </Select>
      <div className="grid gap-3">
        {items.map((n) => (
          <Link key={n._id} to={`${pathname}/${n._id}`} className={`rounded-xl border border-line bg-card p-4 ${n.isRead ? '' : 'border-navy-900/30'}`}>
            <div className="flex justify-between gap-3">
              <p className="font-medium">{n.title || n.type}</p>
              {!n.isRead ? <span className="text-xs text-brand">Unread</span> : null}
            </div>
            <p className="mt-1 text-sm text-ink-600">{n.message || n.body}</p>
            <p className="mt-2 text-xs text-ink-400">{formatDateTime(n.createdAt)}</p>
          </Link>
        ))}
        {!items.length ? <Card className="p-10 text-center text-sm text-ink-400">No notifications.</Card> : null}
      </div>
    </div>
  )
}

export function NotificationDetailPage() {
  const { notificationId } = useParams()
  const query = useQuery({
    queryKey: ['notification', notificationId],
    queryFn: async () => {
      const n = await notificationApi.get(notificationId)
      await notificationApi.markRead(notificationId)
      return n
    },
  })
  const n = query.data
  return (
    <div className="max-w-xl">
      <PageHeader title={n?.title || n?.type || 'Notification'} />
      <Card className="p-6">
        <p>{n?.message || n?.body}</p>
        <p className="mt-4 text-sm text-ink-400">{formatDateTime(n?.createdAt)}</p>
        {String(n?.data?.link || '').startsWith('/') ? <Link to={n.data.link} className="mt-4 inline-block"><Button variant="secondary">Open</Button></Link> : null}
      </Card>
    </div>
  )
}
