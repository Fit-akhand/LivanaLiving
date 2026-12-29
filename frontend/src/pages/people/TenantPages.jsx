import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { BedDouble, ArrowLeftRight, CalendarClock, ClipboardCheck, LogOut, MoreHorizontal, Pencil, SlidersHorizontal, UserPlus, Plus } from 'lucide-react'
import { advanceApi, allocationApi, bedApi, complaintApi, paymentApi, propertyApi, rentApi, roomApi, tenantApi, enquiryApi } from '../../services/apis'
import { Button, Card, Field, FilterPills, Input, PageHeader, Select, StatusBadge, Tabs, Textarea } from '../../components/ui'
import { DataTable } from '../../components/tables/DataTable'
import { Modal } from '../../components/modals/Modal'
import { toast } from '../../store/toastStore'
import { fieldErrors } from '../../services/apiClient'
import { formatDate, formatINR, nameOf, toInputDate } from '../../utils/format'
import { asArray } from '../../utils/collections'
import { usePropertyStore } from '../../store/propertyStore'
import { can } from '../../config/authz'
import { PERMISSIONS, ROLES } from '../../config/permissions'
import { useAuthStore } from '../../store/authStore'
import { InviteShare } from '../../components/ui/InviteShare'
import { DepositPanel } from './DepositPages'
import { AdvancePanel, canSeeAdvances } from '../../components/money/Advances'
import { AdvanceActions } from '../../components/money/AdvanceCard'
import { RentPlanModal } from '../../components/money/RentPlanModal'
import { ShiftRoomModal } from '../../components/money/ShiftRoomModal'
import { PaymentRows } from '../../components/money/PaymentRows'
import { TenantProfile } from './TenantProfile'
import { KycPanel } from '../kyc/KycPanel'
import { TenantCards } from './TenantCards'
import { DateInput } from '../../components/ui/DateInput'
import { useKept } from '../../utils/useKept'

export function TenantListPage() {
  const user = useAuthStore((s) => s.user)
  const propertyId = usePropertyStore((s) => s.currentPropertyId)
  const [status, setStatus] = useKept('status', 'ACTIVE')
  const [search, setSearch] = useKept('search', '')
  const navigate = useNavigate()
  const [choosing, setChoosing] = useState(false)
  const canExisting = can(user, PERMISSIONS.ADD_TENANTS)
  const canNew = can(user, PERMISSIONS.MANAGE_BOOKINGS)
  const tenants = useQuery({
    queryKey: ['tenants', 'cards', { propertyId, status }],
    queryFn: () => tenantApi.cards({ status, ...(propertyId ? { propertyId } : {}) }),
    refetchOnMount: 'always',
  })
  const rows = asArray(tenants.data).filter((t) => {
    const q = search.trim().toLowerCase()
    if (!q) return true
    return [t.name, t.phone, t.email, t.stay?.roomNumber].join(' ').toLowerCase().includes(q)
  })
  return (
    <div>
      <PageHeader
        title="Tenants"
        description="New residents are added from Bookings; people already living here are added from a vacant bed on the Floor map."
        actions={
          <>
            {canExisting || canNew ? (
              <Button onClick={() => (canExisting && canNew ? setChoosing(true) : navigate(canNew ? '/bookings/new' : '/rooms'))}><Plus size={16} aria-hidden="true" /> Add resident</Button>
            ) : null}
          </>
        }
      />
      <Modal open={choosing} title="Who are you adding?" onClose={() => setChoosing(false)}>
        <div className="grid gap-3">
          <button type="button" onClick={() => navigate('/bookings/new')} className="rounded-2xl border border-line p-4 text-left active:bg-brand-soft/50">
            <span className="block font-display text-lg text-ink-950">Someone new</span>
            <span className="block text-sm text-ink-600">Make a booking, then move them in.</span>
          </button>
          <button type="button" onClick={() => navigate('/rooms')} className="rounded-2xl border border-line p-4 text-left active:bg-brand-soft/50">
            <span className="block font-display text-lg text-ink-950">Someone who already lives here</span>
            <span className="block text-sm text-ink-600">On the Rooms map, tap a vacant bed and press “Add resident”.</span>
          </button>
          <button type="button" onClick={() => navigate('/import')} className="rounded-2xl border border-line p-4 text-left active:bg-brand-soft/50">
            <span className="block font-display text-lg text-ink-950">Many at once, from Excel</span>
            <span className="block text-sm text-ink-600">Fill one sheet for everybody who already lives here.</span>
          </button>
        </div>
      </Modal>
      <div className="mb-4 grid gap-3">
        <Input type="search" className="max-w-sm" placeholder="Search name, phone or room…" aria-label="Search tenants" value={search} onChange={(e) => setSearch(e.target.value)} />
        <FilterPills
          label="Resident status"
          options={[
            { value: 'ACTIVE', label: 'Active' },
            { value: 'NOTICE_PERIOD', label: 'On notice' },
            { value: 'LEFT', label: 'Left' },
            { value: 'ALL', label: 'All' },
          ]}
          value={status}
          onChange={setStatus}
        />
      </div>
      <TenantCards
        key={`${propertyId}-${status}`}
        query={tenants}
        rows={rows}
        emptyAction={
          can(user, PERMISSIONS.MANAGE_BOOKINGS) ? (
            <Link to="/bookings/new">
              <Button><Plus size={16} aria-hidden="true" /> New booking</Button>
            </Link>
          ) : null
        }
      />
    </div>
  )
}

export function TenantFormPage({ mode }) {
  const { tenantId } = useParams()
  const navigate = useNavigate()
  const properties = useQuery({ queryKey: ['properties'], queryFn: propertyApi.list })
  const existing = useQuery({
    queryKey: ['tenant', tenantId],
    queryFn: () => tenantApi.get(tenantId),
    enabled: mode === 'edit',
  })
  const currentPropertyId = usePropertyStore((s) => s.currentPropertyId)
  // "Add as tenant" on an enquiry arrives with the details already known.
  const [preset] = useSearchParams()
  const [form, setForm] = useState({
    propertyId: preset.get('propertyId') || currentPropertyId || '',
    name: preset.get('name') || '',
    phone: preset.get('phone') || '',
    email: preset.get('email') || '',
    gender: preset.get('gender') || 'MALE',
    address: '',
    moveInDate: toInputDate(new Date()),
    emergencyName: '',
    emergencyPhone: '',
    emergencyRelationship: '',
  })
  const [errors, setErrors] = useState({})
  const [error, setError] = useState('')
  useEffect(() => {
    if (existing.data) {
      const t = existing.data
      setForm({
        propertyId: t.property?._id || t.property || '',
        name: t.name || '',
        phone: t.phone || '',
        email: t.email || '',
        gender: t.gender || 'MALE',
        address: t.address || '',
        moveInDate: toInputDate(t.moveInDate),
        emergencyName: t.emergencyContact?.name || '',
        emergencyPhone: t.emergencyContact?.phone || '',
        emergencyRelationship: t.emergencyContact?.relationship || '',
      })
    }
  }, [existing.data])

  const mutation = useMutation({
    mutationFn: () => {
      const body = {
        name: form.name,
        phone: form.phone,
        email: form.email || '',
        gender: form.gender,
        address: form.address || undefined,
        moveInDate: form.moveInDate,
        emergencyContact: {
          name: form.emergencyName || undefined,
          phone: form.emergencyPhone || undefined,
          relationship: form.emergencyRelationship || undefined,
        },
      }
      if (mode === 'create') body.propertyId = form.propertyId
      return mode === 'edit' ? tenantApi.update(tenantId, body) : tenantApi.create(body)
    },
    onSuccess: (tenant) => {
      if (mode === 'create') {
        const enquiryId = preset.get('enquiryId')
        if (enquiryId) enquiryApi.update(enquiryId, { tenantId: tenant._id }).catch(() => toast.warning('The enquiry could not be marked as joined.'))
        toast.success('Tenant created. Now allocate a bed.')
        navigate(`/allocations/new?tenantId=${tenant._id}&propertyId=${form.propertyId}`)
        return
      }
      toast.success('Tenant updated successfully.')
      navigate(`/tenants/${tenant._id || tenantId}`)
    },
    onError: (err) => {
      setErrors(fieldErrors(err))
      setError(err.message)
    },
  })

  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader title={mode === 'edit' ? 'Edit tenant' : 'Add existing resident'} description={mode === 'edit' ? undefined : 'Only for people who already live here. For someone new, make a booking.'} />
      <Card className="p-6">
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            mutation.mutate()
          }}
        >
          {mode === 'create' ? (
            <Field label="Property" required error={errors.propertyId}>
              <Select value={form.propertyId} onChange={(e) => setForm({ ...form, propertyId: e.target.value })}>
                <option value="">Select</option>
                {asArray(properties.data).map((p) => (
                  <option key={p._id} value={p._id}>
                    {p.name}
                  </option>
                ))}
              </Select>
            </Field>
          ) : null}
          <Field label="Name" required error={errors.name}>
            <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Phone" required error={errors.phone}>
              <Input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
            </Field>
            <Field label="Email" error={errors.email}>
              <Input value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
            </Field>
          </div>
          <Field label="Gender">
            <Select value={form.gender} onChange={(e) => setForm({ ...form, gender: e.target.value })}>
              {['MALE', 'FEMALE', 'OTHER'].map((g) => (
                <option key={g}>{g}</option>
              ))}
            </Select>
          </Field>
          <Field label="Address">
            <Input value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
          </Field>
          <Field label="Move-in date" required>
            <DateInput value={form.moveInDate} onChange={(e) => setForm({ ...form, moveInDate: e.target.value })} />
          </Field>
          <p className="text-xs uppercase tracking-[0.14em] text-ink-400">Emergency contact</p>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Name">
              <Input value={form.emergencyName} onChange={(e) => setForm({ ...form, emergencyName: e.target.value })} />
            </Field>
            <Field label="Phone">
              <Input value={form.emergencyPhone} onChange={(e) => setForm({ ...form, emergencyPhone: e.target.value })} />
            </Field>
            <Field label="Relationship">
              <Input value={form.emergencyRelationship} onChange={(e) => setForm({ ...form, emergencyRelationship: e.target.value })} />
            </Field>
          </div>
          {error ? <p className="text-sm text-danger">{error}</p> : null}
          <Button type="submit" loading={mutation.isPending}>
            Save
          </Button>
        </form>
      </Card>
    </div>
  )
}

export function TenantDetailPage() {
  const { tenantId } = useParams()
  const user = useAuthStore((s) => s.user)
  const qc = useQueryClient()
  const [searchParams] = useSearchParams()
  const [tab, setTab] = useState(searchParams.get('tab') || 'overview')
  const [inviteOpen, setInviteOpen] = useState(false)
  const [planOpen, setPlanOpen] = useState(false)
  const [shiftOpen, setShiftOpen] = useState(false)
  const [inviteLink, setInviteLink] = useState('')
  const [noticeOpen, setNoticeOpen] = useState(false)
  const [moveOpen, setMoveOpen] = useState(false)
  const [actionsOpen, setActionsOpen] = useState(false)
  const [noticeDate, setNoticeDate] = useState('')
  const [moveDate, setMoveDate] = useState(toInputDate(new Date()))
  const tenant = useQuery({ queryKey: ['tenant', tenantId], queryFn: () => tenantApi.get(tenantId) })
  const allocations = useQuery({ queryKey: ['allocations'], queryFn: () => allocationApi.list() })
  const dues = useQuery({ queryKey: ['rent-dues', tenantId], queryFn: () => rentApi.dues({ tenantId }) })
  const payments = useQuery({
    queryKey: ['payments', { tenantId }],
    queryFn: () => paymentApi.list({ tenantId }),
  })
  const advances = useQuery({ queryKey: ['advances', { tenantId }], queryFn: () => advanceApi.list({ tenantId }), enabled: canSeeAdvances(user) })
  const complaints = useQuery({
    queryKey: ['complaints', { tenantId }],
    queryFn: () => complaintApi.list({ tenantId }),
  })
  const t = tenant.data
  const stay = asArray(allocations.data).filter((a) => (a.tenant?._id || a.tenant) === tenantId)
  const active = stay.find((a) => a.status === 'ACTIVE')

  const invite = useMutation({
    mutationFn: () => tenantApi.invite(tenantId),
    onSuccess: (link) => {
      // The server answers with { invitationUrl, expiresAt, ... }. Show only the link, never the raw response.
      const url = typeof link === 'string' ? link : link?.invitationUrl || link?.invitationLink
      if (!url) { toast.error('The invitation was created but no link came back. Try again.'); return }
      setInviteLink(url)
      toast.success('Invitation created.')
    },
    onError: (e) => toast.error(e.message),
  })
  const notice = useMutation({
    mutationFn: () => tenantApi.notice(tenantId, { expectedMoveOutDate: noticeDate }),
    onSuccess: () => {
      toast.success('Notice period started.')
      setNoticeOpen(false)
      qc.invalidateQueries({ queryKey: ['tenant', tenantId] })
    },
    onError: (e) => toast.error(e.message),
  })
  const cancelNotice = useMutation({
    mutationFn: () => tenantApi.cancelNotice(tenantId),
    onSuccess: () => { toast.success('Notice withdrawn. The tenant is staying on.'); qc.invalidateQueries({ queryKey: ['tenant', tenantId] }) },
    onError: (e) => toast.error(e.message),
  })
  const moveOut = useMutation({
    mutationFn: () => tenantApi.moveOut(tenantId, { actualMoveOutDate: moveDate }),
    onSuccess: () => {
      toast.success('Tenant moved out. The bed is free and monthly rent has stopped.')
      setMoveOpen(false)
      qc.invalidateQueries({ queryKey: ['tenant', tenantId] })
      qc.invalidateQueries({ queryKey: ['allocations'] })
      qc.invalidateQueries({ queryKey: ['rent-plans'] })
    },
    onError: (e) => toast.error(e.message),
  })

  if (tenant.isError) return <p className="text-danger">{tenant.error.message}</p>

  return (
    <div>
      <PageHeader
        title={t?.name || 'Tenant'}
        description={t ? `${nameOf(t.property)} · ${t.phone}` : ''}
        actions={
          t ? (
            <>
              {/* Mobile: compact single row + bottom-sheet Actions menu so content stays above the fold */}
              <div className="flex w-full items-center gap-2 sm:hidden">
                {t.status !== 'LEFT' ? (
                  <Link to={`/tenants/${tenantId}/onboarding`} className="flex-1">
                    <Button size="sm" variant="secondary" className="w-full">
                      <ClipboardCheck size={15} /> Checklist
                    </Button>
                  </Link>
                ) : null}
                <Button size="sm" variant="secondary" className="flex-1" onClick={() => { setInviteOpen(true); setInviteLink('') }}>
                  <UserPlus size={15} /> Invite
                </Button>
                <Button size="sm" onClick={() => setActionsOpen(true)}>
                  <MoreHorizontal size={16} /> Actions
                </Button>
              </div>

              {/* Desktop / Tablet: inline actions */}
              <div className="hidden flex-wrap items-center gap-2 sm:flex">
                {t.status !== 'LEFT' ? (
                  <Link to={`/tenants/${tenantId}/onboarding`}>
                    <Button variant="secondary">Move-in checklist</Button>
                  </Link>
                ) : null}
                {can(user, PERMISSIONS.EDIT_TENANTS) ? (
                  <Link to={`/tenants/${tenantId}/edit`}>
                    <Button variant="secondary">Edit</Button>
                  </Link>
                ) : null}
                <Link to={`/tenants/${tenantId}/room-list/${t.status === 'ACTIVE' ? 'in' : 'out'}`}>
                  <Button variant="secondary">Room list</Button>
                </Link>
                {t.status !== 'LEFT' && can(user, PERMISSIONS.ADD_DUES) && user?.role !== ROLES.STAFF ? (
                  <Button variant="secondary" onClick={() => setPlanOpen(true)}>Update profile</Button>
                ) : null}
                {active && ['ACTIVE', 'NOTICE_PERIOD'].includes(t.status) && can(user, PERMISSIONS.EDIT_ALLOCATIONS) ? (
                  <Button variant="secondary" onClick={() => setShiftOpen(true)}>Shift</Button>
                ) : null}
                <Button variant="secondary" onClick={() => { setInviteOpen(true); setInviteLink('') }}>
                  Invite
                </Button>
                {t.status === 'ACTIVE' ? (
                  <Button variant="secondary" onClick={() => setNoticeOpen(true)}>
                    Start notice
                  </Button>
                ) : null}
                {t.status === 'NOTICE_PERIOD' ? (
                  <Button variant="secondary" loading={cancelNotice.isPending} onClick={() => cancelNotice.mutate()}>
                    Cancel notice
                  </Button>
                ) : null}
                {t.status !== 'LEFT' ? (
                  <Button variant="danger" onClick={() => setMoveOpen(true)}>
                    Move out
                  </Button>
                ) : null}
              </div>
            </>
          ) : null
        }
      />
      <div className="mb-4 flex flex-wrap gap-2">
        <StatusBadge status={t?.status} />
        {active ? (
          <span className="text-sm text-ink-600">
            {active.room?._id ? <Link to={`/rooms/${active.room._id}`} className="text-brand hover:underline">Room {active.room.roomNumber}</Link> : `Room ${active.room?.roomNumber}`} · Bed {active.bed?.bedNumber}
          </span>
        ) : null}
      </div>
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { id: 'overview', label: 'Overview' },
          { id: 'stay', label: 'Stay' },
          { id: 'rent', label: 'Rent' },
          { id: 'payments', label: 'Payments' },
          ...(canSeeAdvances(user) ? [{ id: 'advance', label: 'Advance' }] : []),
          { id: 'deposit', label: 'Deposit' },
          { id: 'kyc', label: 'KYC & agreement' },
          { id: 'complaints', label: 'Complaints' },
        ]}
      />
      <div className="mt-5">
        {tab === 'overview' && t ? <TenantProfile tenant={t} active={active} dues={asArray(dues.data)} payments={asArray(payments.data)} complaints={asArray(complaints.data)} onTab={setTab} /> : null}
        {tab === 'stay' ? (
          <DataTable
            rows={stay}
            rowTo={(a) => `/allocations/${a._id}`}
            emptyTitle="No allocations"
            columns={[
              { key: 'room', header: 'Room', render: (a) => a.room?.roomNumber },
              { key: 'bed', header: 'Bed', render: (a) => a.bed?.bedNumber },
              { key: 'status', header: 'Status', render: (a) => <StatusBadge status={a.status} /> },
              { key: 'startDate', header: 'Start', render: (a) => formatDate(a.startDate) },
              { key: 'endDate', header: 'End', render: (a) => formatDate(a.endDate) },
            ]}
          />
        ) : null}
        {tab === 'rent' ? (
          <DataTable
            rows={dues.data || []}
            emptyTitle="No rent dues"
            columns={[
              { key: 'billingMonth', header: 'Month' },
              { key: 'amount', header: 'Amount', render: (d) => formatINR(d.amount) },
              { key: 'paidAmount', header: 'Paid', render: (d) => formatINR(d.paidAmount) },
              { key: 'status', header: 'Status', render: (d) => <StatusBadge status={d.status} /> },
              { key: 'dueDate', header: 'Due', render: (d) => formatDate(d.dueDate) },
              ...(canSeeAdvances(user) ? [{ key: 'advance', header: 'From advance', render: (d) => {
                const paid = asArray(advances.data?.advances).filter((a) => a.status === 'ACTIVE' && a.applied?.some((x) => String(x.due) === String(d._id)))
                return paid.length ? <span className="grid gap-1">{paid.map((a) => <span key={a._id} className="text-xs text-ink-600">{formatINR(a.applied.filter((x) => String(x.due) === String(d._id)).reduce((s, x) => s + x.amount, 0))} · {a.receiptNumber}<br /><AdvanceActions advance={a} /></span>)}</span> : '—'
              } }] : []),
            ]}
          />
        ) : null}
        {tab === 'payments' ? <PaymentRows payments={payments.data} dues={dues.data} loading={payments.isLoading} error={payments.error} /> : null}
        {tab === 'advance' && t && canSeeAdvances(user) ? <AdvancePanel tenant={t} /> : null}
        {tab === 'deposit' && t ? <DepositPanel tenant={t} /> : null}
        {tab === 'kyc' && t ? <KycPanel tenant={t} /> : null}
        {tab === 'complaints' ? (
          <DataTable
            rows={complaints.data || []}
            rowTo={(c) => `/complaints/${c._id}`}
            emptyTitle="No complaints"
            columns={[
              { key: 'title', header: 'Title' },
              { key: 'status', header: 'Status', render: (c) => <StatusBadge status={c.status} /> },
              { key: 'createdAt', header: 'Created', render: (c) => formatDate(c.createdAt) },
            ]}
          />
        ) : null}
      </div>

      <RentPlanModal open={planOpen} onClose={() => setPlanOpen(false)} tenant={t} />
      {shiftOpen && active ? <ShiftRoomModal open tenant={t} propertyId={t.property?._id || t.property} currentBedId={active.bed?._id} onClose={() => setShiftOpen(false)} /> : null}
      <Modal open={actionsOpen} title={t?.name || 'Resident actions'} onClose={() => setActionsOpen(false)}>
        <div className="grid gap-2.5">
          {t?.status !== 'LEFT' ? (
            <Link
              to={`/tenants/${tenantId}/onboarding`}
              onClick={() => setActionsOpen(false)}
              className="pressable flex items-center gap-3 rounded-2xl border border-line bg-paper/50 p-3.5 hover:border-brand/40"
            >
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-brand-soft text-brand"><ClipboardCheck size={18} /></span>
              <span>
                <span className="block text-sm font-semibold text-ink-950">Move-in checklist</span>
                <span className="block text-xs text-ink-600">Check ID, photo, agreement &amp; deposit</span>
              </span>
            </Link>
          ) : null}
          {t ? (
            <Link
              to={`/tenants/${tenantId}/room-list/${t.status === 'ACTIVE' ? 'in' : 'out'}`}
              onClick={() => setActionsOpen(false)}
              className="pressable flex items-center gap-3 rounded-2xl border border-line bg-paper/50 p-3.5 hover:border-brand/40"
            >
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-brand-soft text-brand"><BedDouble size={18} /></span>
              <span>
                <span className="block text-sm font-semibold text-ink-950">Room list</span>
                <span className="block text-xs text-ink-600">Things in the room, their condition and photos</span>
              </span>
            </Link>
          ) : null}
          {can(user, PERMISSIONS.EDIT_TENANTS) ? (
            <Link
              to={`/tenants/${tenantId}/edit`}
              onClick={() => setActionsOpen(false)}
              className="pressable flex items-center gap-3 rounded-2xl border border-line bg-paper/50 p-3.5 hover:border-brand/40"
            >
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-ink-100 text-ink-800"><Pencil size={18} /></span>
              <span>
                <span className="block text-sm font-semibold text-ink-950">Edit resident details</span>
                <span className="block text-xs text-ink-600">Change name, phone, email or address</span>
              </span>
            </Link>
          ) : null}
          {t && t.status !== 'LEFT' && can(user, PERMISSIONS.ADD_DUES) && user?.role !== ROLES.STAFF ? (
            <button
              type="button"
              onClick={() => { setActionsOpen(false); setPlanOpen(true) }}
              className="pressable flex items-center gap-3 rounded-2xl border border-line bg-paper/50 p-3.5 text-left hover:border-brand/40"
            >
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-blue-500/10 text-blue-600 dark:text-blue-400"><SlidersHorizontal size={18} /></span>
              <span>
                <span className="block text-sm font-semibold text-ink-950">Update rent plan</span>
                <span className="block text-xs text-ink-600">Change monthly rent or due day</span>
              </span>
            </button>
          ) : null}
          {t && active && ['ACTIVE', 'NOTICE_PERIOD'].includes(t.status) && can(user, PERMISSIONS.EDIT_ALLOCATIONS) ? (
            <button
              type="button"
              onClick={() => { setActionsOpen(false); setShiftOpen(true) }}
              className="pressable flex items-center gap-3 rounded-2xl border border-line bg-paper/50 p-3.5 text-left hover:border-brand/40"
            >
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-violet-500/10 text-violet-600 dark:text-violet-400"><ArrowLeftRight size={18} /></span>
              <span>
                <span className="block text-sm font-semibold text-ink-950">Shift bed</span>
                <span className="block text-xs text-ink-600">Move to another room or bed</span>
              </span>
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => { setActionsOpen(false); setInviteOpen(true); setInviteLink('') }}
            className="pressable flex items-center gap-3 rounded-2xl border border-line bg-paper/50 p-3.5 text-left hover:border-brand/40"
          >
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"><UserPlus size={18} /></span>
            <span>
              <span className="block text-sm font-semibold text-ink-950">Invite to app</span>
              <span className="block text-xs text-ink-600">Send resident portal login link on WhatsApp</span>
            </span>
          </button>
          {t?.status === 'ACTIVE' ? (
            <button
              type="button"
              onClick={() => { setActionsOpen(false); setNoticeOpen(true) }}
              className="pressable flex items-center gap-3 rounded-2xl border border-line bg-paper/50 p-3.5 text-left hover:border-brand/40"
            >
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-orange-500/10 text-orange-600 dark:text-orange-400"><CalendarClock size={18} /></span>
              <span>
                <span className="block text-sm font-semibold text-ink-950">Start notice period</span>
                <span className="block text-xs text-ink-600">Record expected move-out date</span>
              </span>
            </button>
          ) : null}
          {t?.status === 'NOTICE_PERIOD' ? (
            <button
              type="button"
              disabled={cancelNotice.isPending}
              onClick={() => { setActionsOpen(false); cancelNotice.mutate() }}
              className="pressable flex items-center gap-3 rounded-2xl border border-line bg-paper/50 p-3.5 text-left hover:border-brand/40"
            >
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-orange-500/10 text-orange-600 dark:text-orange-400"><CalendarClock size={18} /></span>
              <span>
                <span className="block text-sm font-semibold text-ink-950">Cancel notice</span>
                <span className="block text-xs text-ink-600">Resident decided to stay on</span>
              </span>
            </button>
          ) : null}
          {t?.status !== 'LEFT' ? (
            <button
              type="button"
              onClick={() => { setActionsOpen(false); setMoveOpen(true) }}
              className="pressable flex items-center gap-3 rounded-2xl border border-danger/30 bg-danger-bg/60 p-3.5 text-left hover:border-danger"
            >
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-danger text-white"><LogOut size={18} /></span>
              <span>
                <span className="block text-sm font-semibold text-danger">Move out</span>
                <span className="block text-xs text-danger/85">End stay, free bed &amp; stop monthly rent</span>
              </span>
            </button>
          ) : null}
        </div>
      </Modal>
      <Modal
        open={inviteOpen}
        title={`Invite ${t?.name || 'tenant'} to the portal`}
        onClose={() => setInviteOpen(false)}
        footer={
          !inviteLink ? (
            <>
              <Button variant="secondary" onClick={() => setInviteOpen(false)}>Cancel</Button>
              <Button loading={invite.isPending} onClick={() => invite.mutate()}>Create invitation link</Button>
            </>
          ) : (
            <Button onClick={() => setInviteOpen(false)}>Done</Button>
          )
        }
      >
        {inviteLink ? (
          <InviteShare link={inviteLink} name={t?.name} phone={t?.phone} role="a resident" property={nameOf(t?.property)} inviter={user?.name} />
        ) : (
          <p className="text-sm text-ink-600">This makes a one-time link for {t?.name} to set a password and open the resident portal. No e-mail is needed: send it on WhatsApp. The link works for 3 days, and you can create a new one any time. If they already have an account (a lost password or phone), inviting again removes the old password and signs them out; they choose a new one.</p>
        )}
      </Modal>
      <Modal
        open={noticeOpen}
        title="Start notice period"
        onClose={() => setNoticeOpen(false)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setNoticeOpen(false)}>Cancel</Button>
            <Button loading={notice.isPending} onClick={() => notice.mutate()}>Confirm</Button>
          </>
        }
      >
        <Field label="Expected move-out date" required>
          <DateInput value={noticeDate} onChange={(e) => setNoticeDate(e.target.value)} />
        </Field>
      </Modal>
      <Modal
        open={moveOpen}
        title="Move this tenant out?"
        onClose={() => setMoveOpen(false)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setMoveOpen(false)}>Cancel</Button>
            <Button variant="danger" loading={moveOut.isPending} onClick={() => moveOut.mutate()}>Move out</Button>
          </>
        }
      >
        <div className="grid gap-4">
          <p className="text-sm text-ink-600">This ends the stay, frees the bed and stops monthly rent. Unpaid dues stay on record; settle the deposit from the Deposit tab.</p>
          <Field label="Move-out date" required>
            <DateInput value={moveDate} onChange={(e) => setMoveDate(e.target.value)} />
          </Field>
        </div>
      </Modal>
    </div>
  )
}

function Info({ label, value }) {
  return (
    <div>
      <p className="text-xs uppercase tracking-[0.14em] text-ink-400">{label}</p>
      <p className="mt-1">{value}</p>
    </div>
  )
}

export function AllocationListPage() {
  const user = useAuthStore((s) => s.user)
  const propertyId = usePropertyStore((s) => s.currentPropertyId)
  const query = useQuery({
    queryKey: ['allocations', propertyId],
    queryFn: () => allocationApi.list(propertyId ? { propertyId } : {}),
  })
  return (
    <div>
      <PageHeader
        title="Allocations"
        description="Who is in which bed. New residents get their bed from Bookings; use this to move someone to another bed."
        actions={
          can(user, PERMISSIONS.ADD_ALLOCATIONS) ? (
            <Link to="/allocations/new">
              <Button>New allocation</Button>
            </Link>
          ) : null
        }
      />
      <DataTable
        loading={query.isLoading}
        error={query.error}
        onRetry={() => query.refetch()}
        rows={query.data || []}
        rowTo={(a) => `/allocations/${a._id}`}
        emptyTitle="No allocations"
        emptyDescription="Allocate a tenant to an available bed to occupy inventory."
        columns={[
          { key: 'tenant', header: 'Tenant', render: (a) => nameOf(a.tenant) },
          { key: 'property', header: 'Property', render: (a) => nameOf(a.property) },
          { key: 'room', header: 'Room', render: (a) => a.room?.roomNumber },
          { key: 'bed', header: 'Bed', render: (a) => a.bed?.bedNumber },
          { key: 'status', header: 'Status', render: (a) => <StatusBadge status={a.status} /> },
          { key: 'startDate', header: 'Start', render: (a) => formatDate(a.startDate) },
        ]}
      />
    </div>
  )
}

export function AllocationCreatePage() {
  const navigate = useNavigate()
  const properties = useQuery({ queryKey: ['properties'], queryFn: propertyApi.list })
  const [params] = useSearchParams()
  const currentPropertyId = usePropertyStore((s) => s.currentPropertyId)
  const user = useAuthStore((s) => s.user)
  const [propertyId, setPropertyId] = useState(params.get('propertyId') || currentPropertyId || '')
  const [roomId, setRoomId] = useState('')
  const [bedId, setBedId] = useState('')
  const [tenantId, setTenantId] = useState(params.get('tenantId') || '')
  const [startDate, setStartDate] = useState(toInputDate(new Date()))
  const [notes, setNotes] = useState('')
  const [error, setError] = useState('')
  // Only beds that are actually free, grouped by room.
  const freeBeds = useQuery({
    queryKey: ['beds', 'available', propertyId],
    queryFn: () => bedApi.listByProperty({ propertyId, status: 'AVAILABLE' }),
    enabled: Boolean(propertyId),
  })
  const activeAllocations = useQuery({
    queryKey: ['allocations', { propertyId, status: 'ACTIVE' }],
    queryFn: () => allocationApi.list({ propertyId, status: 'ACTIVE' }),
    enabled: Boolean(propertyId),
  })
  const tenants = useQuery({
    queryKey: ['tenants', { propertyId, status: 'ACTIVE' }],
    queryFn: () => tenantApi.list({ propertyId, status: 'ACTIVE' }),
    enabled: Boolean(propertyId),
  })
  const bedsByRoom = new Map()
  for (const b of asArray(freeBeds.data)) {
    const rid = b.room?._id || b.room
    if (!bedsByRoom.has(rid)) bedsByRoom.set(rid, { room: b.room, beds: [] })
    bedsByRoom.get(rid).beds.push(b)
  }
  const roomOptions = [...bedsByRoom.values()].sort((a, b) =>
    String(a.room?.roomNumber).localeCompare(String(b.room?.roomNumber), undefined, { numeric: true })
  )
  const bedOptions = bedsByRoom.get(roomId)?.beds || []
  const allocatedIds = new Set(
    asArray(activeAllocations.data)
      .filter((a) => a.status === 'ACTIVE')
      .map((a) => a.tenant?._id || a.tenant)
  )
  const unallocatedTenants = asArray(tenants.data).filter(
    (t) => !allocatedIds.has(t._id) || t._id === tenantId
  )
  const mutation = useMutation({
    mutationFn: () => allocationApi.create({ tenantId, bedId, startDate, notes: notes || undefined }),
    onSuccess: (a) => {
      if (can(user, PERMISSIONS.ADD_DUES)) {
        toast.success('Bed allocated. Set up the monthly rent next.')
        navigate(`/rent/plans/new?tenantId=${tenantId}&allocationId=${a._id}`)
        return
      }
      toast.success('Bed allocated successfully.')
      navigate(`/allocations/${a._id}`)
    },
    onError: (e) => setError(e.message),
  })

  return (
    <div className="mx-auto max-w-xl">
      <PageHeader title="Allocate a bed" description="Property → room → available bed → tenant." />
      <Card className="p-6">
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            mutation.mutate()
          }}
        >
          <Field label="Property" required>
            <Select value={propertyId} onChange={(e) => { setPropertyId(e.target.value); setRoomId(''); setBedId(''); setTenantId('') }}>
              <option value="">Select</option>
              {asArray(properties.data).map((p) => (
                <option key={p._id} value={p._id}>{p.name}</option>
              ))}
            </Select>
          </Field>
          <Field label={`Room (${roomOptions.length} with free beds)`} required>
            <Select value={roomId} onChange={(e) => { setRoomId(e.target.value); setBedId('') }} disabled={!propertyId}>
              <option value="">Select</option>
              {roomOptions.map(({ room, beds }) => (
                <option key={room?._id || room} value={room?._id || room}>
                  Room {room?.roomNumber} · {beds.length} free {beds.length === 1 ? 'bed' : 'beds'}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Available bed" required>
            <Select value={bedId} onChange={(e) => setBedId(e.target.value)} disabled={!roomId}>
              <option value="">Select</option>
              {bedOptions.map((b) => (
                <option key={b._id} value={b._id}>{b.bedNumber}</option>
              ))}
            </Select>
          </Field>
          <Field label="Tenant" required>
            <Select value={tenantId} onChange={(e) => setTenantId(e.target.value)} disabled={!propertyId}>
              <option value="">Select</option>
              {unallocatedTenants.map((t) => (
                <option key={t._id} value={t._id}>{t.name} · {t.phone}</option>
              ))}
            </Select>
          </Field>
          <Field label="Start date" required>
            <DateInput value={startDate} onChange={(e) => setStartDate(e.target.value)} />
          </Field>
          <Field label="Notes">
            <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} />
          </Field>
          {error ? <p className="text-sm text-danger">{error}</p> : null}
          <Button type="submit" loading={mutation.isPending} disabled={!bedId || !tenantId}>
            Confirm allocation
          </Button>
        </form>
      </Card>
    </div>
  )
}

export function AllocationDetailPage() {
  const { allocationId } = useParams()
  const [endOpen, setEndOpen] = useState(false)
  const [endDate, setEndDate] = useState(toInputDate(new Date()))
  const query = useQuery({ queryKey: ['allocation', allocationId], queryFn: () => allocationApi.get(allocationId) })
  const qc = useQueryClient()
  const end = useMutation({
    mutationFn: () => allocationApi.end(allocationId, { endDate }),
    onSuccess: () => {
      toast.success('Allocation ended.')
      setEndOpen(false)
      qc.invalidateQueries({ queryKey: ['allocation', allocationId] })
    },
    onError: (e) => toast.error(e.message),
  })
  const a = query.data
  return (
    <div className="max-w-2xl">
      <PageHeader
        title="Allocation"
        actions={
          a?.status === 'ACTIVE' ? (
            <Button variant="danger" onClick={() => setEndOpen(true)}>
              End allocation
            </Button>
          ) : null
        }
      />
      <Card className="grid gap-3 p-6">
        <Info label="Tenant" value={nameOf(a?.tenant)} />
        <Info label="Property" value={nameOf(a?.property)} />
        <Info label="Room" value={a?.room?.roomNumber} />
        <Info label="Bed" value={a?.bed?.bedNumber} />
        <Info label="Status" value={<StatusBadge status={a?.status} />} />
        <Info label="Start" value={formatDate(a?.startDate)} />
        <Info label="End" value={formatDate(a?.endDate)} />
        <Info label="Notes" value={a?.notes || '—'} />
      </Card>
      <Modal
        open={endOpen}
        title="End this allocation?"
        onClose={() => setEndOpen(false)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setEndOpen(false)}>Cancel</Button>
            <Button variant="danger" loading={end.isPending} onClick={() => end.mutate()}>End allocation</Button>
          </>
        }
      >
        <p className="mb-4 text-sm text-ink-600">The bed should become available again after the backend processes this.</p>
        <Field label="End date">
          <DateInput value={endDate} onChange={(e) => setEndDate(e.target.value)} />
        </Field>
      </Modal>
    </div>
  )
}
