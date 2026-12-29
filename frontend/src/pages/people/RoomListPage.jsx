import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ImagePlus, Plus, Trash2 } from 'lucide-react'
import { roomListApi } from '../../services/apis'
import { Badge, Button, Card, EmptyState, ErrorState, Field, Input, PageHeader, Select, Skeleton, Textarea } from '../../components/ui'
import { ConfirmDialog } from '../../components/modals/Modal'
import { toast } from '../../store/toastStore'
import { useAuthStore } from '../../store/authStore'
import { can } from '../../config/authz'
import { PERMISSIONS } from '../../config/permissions'
import { formatDateTime, formatINR } from '../../utils/format'

const CONDITIONS = { GOOD: 'Good', WORN: 'Used, but works', DAMAGED: 'Damaged', MISSING: 'Missing' }
const STATES = { DRAFT: ['neutral', 'Not sent yet'], WAITING: ['warning', 'Waiting for the resident'], WRONG: ['danger', 'Resident says it is not right'], AGREED: ['success', 'Resident agreed'] }
const TITLES = { IN: 'Room list at move-in', OUT: 'Room list at leaving' }
const fail = (e) => toast.error(e.errors?.[0]?.message || e.message)
let made = 0
const withKey = (item) => ({ ...item, key: item._id || `new-${(made += 1)}` })
const photoLink = 'inline-flex min-h-11 items-center text-sm font-medium text-brand hover:underline'

// The list as it is shown to everybody who cannot change it.
function ItemRows({ items, photoUrl, charges }) {
  return (
    <ul className="divide-y divide-line">
      {items.map((i) => (
        <li key={i._id} className="flex items-start justify-between gap-3 py-3">
          <div className="min-w-0">
            <p className="break-words font-medium text-ink-950">{i.count} × {i.name}{i.own ? <span className="font-normal text-ink-600"> (own)</span> : null}</p>
            {i.note ? <p className="break-words text-sm text-ink-600">{i.note}</p> : null}
            {i.hasPhoto ? <a href={photoUrl(i._id)} target="_blank" rel="noopener noreferrer" className={photoLink}>See the photo</a> : null}
          </div>
          <div className="shrink-0 text-right text-sm">
            <p className={['DAMAGED', 'MISSING'].includes(i.condition) ? 'font-medium text-danger' : 'text-ink-950'}>{CONDITIONS[i.condition]}</p>
            {charges && i.charge ? <p className="tabular font-semibold text-ink-950">{formatINR(i.charge)}</p> : null}
          </div>
        </li>
      ))}
    </ul>
  )
}

function ItemForm({ item, before, leaving, photoUrl, uploading, onChange, onRemove, onPhoto }) {
  const set = (part) => onChange({ ...item, ...part })
  return (
    <Card className="grid gap-3 p-4">
      <div className="flex items-end gap-2">
        <div className="min-w-0 flex-1"><Field label="Thing" htmlFor={`${item.key}-name`}><Input id={`${item.key}-name`} maxLength={60} value={item.name} onChange={(e) => set({ name: e.target.value })} /></Field></div>
        <div className="w-20"><Field label="How many" htmlFor={`${item.key}-count`}><Input id={`${item.key}-count`} type="number" inputMode="numeric" min="0" max="50" value={item.count} onChange={(e) => set({ count: e.target.value })} /></Field></div>
        <Button variant="ghost" className="w-11 !px-0" aria-label={`Remove ${item.name || 'this row'}`} onClick={onRemove}><Trash2 size={18} /></Button>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Condition" htmlFor={`${item.key}-is`}><Select id={`${item.key}-is`} value={item.condition} onChange={(e) => set({ condition: e.target.value })}>{Object.entries(CONDITIONS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
        <Field label="Note" htmlFor={`${item.key}-note`}><Input id={`${item.key}-note`} maxLength={200} value={item.note} onChange={(e) => set({ note: e.target.value })} /></Field>
      </div>
      {before ? <p className="text-sm text-ink-600">At move-in: {before.count}, {CONDITIONS[before.condition].toLowerCase()}{before.note ? `, ${before.note}` : ''}</p> : null}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" className="h-5 w-5 accent-[var(--color-brand)]" checked={Boolean(item.own)} onChange={(e) => set({ own: e.target.checked })} /> Resident’s own thing</label>
        {leaving && !item.own ? <label className="flex items-center gap-2 text-sm">Take ₹ <Input className="!w-28" type="number" inputMode="numeric" min="0" aria-label={`Amount for ${item.name}`} value={item.charge || ''} onChange={(e) => set({ charge: e.target.value })} /></label> : null}
        {item._id ? (
          <span className="flex items-center gap-3">
            {item.hasPhoto ? <a href={photoUrl(item._id)} target="_blank" rel="noopener noreferrer" className={photoLink}>See photo</a> : null}
            <label className={`inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-line px-3 text-sm font-medium focus-within:ring-4 focus-within:ring-brand/20 ${uploading ? 'pointer-events-none opacity-50' : ''}`}>
              <ImagePlus size={16} aria-hidden="true" /> {item.hasPhoto ? 'Change' : 'Add photo'}
              <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; if (file) onPhoto(file) }} />
            </label>
          </span>
        ) : null}
      </div>
    </Card>
  )
}

export function RoomThingsPage() {
  const { tenantId, kind: part } = useParams()
  const kind = part === 'out' ? 'OUT' : 'IN'
  const qc = useQueryClient()
  const user = useAuthStore((s) => s.user)
  const query = useQuery({ queryKey: ['room-lists', tenantId], queryFn: () => roomListApi.get(tenantId), refetchOnWindowFocus: false })
  const [items, setItems] = useState(null)
  const [dirty, setDirty] = useState(false)
  const [ask, setAsk] = useState(false)
  const data = query.data?.[kind]
  useEffect(() => { setItems(null); setDirty(false) }, [kind, tenantId])
  useEffect(() => { if (data && !dirty) setItems((data.list?.items || data.start).map(withKey)) }, [data, dirty])

  const body = () => ({
    revision: data.list?.revision || 0,
    items: items.map(({ _id, name, count, condition, note, own, charge }) => ({ ...(_id ? { _id } : {}), name: name.trim(), count: Number(count) || 0, condition, note: (note || '').trim(), own: Boolean(own), charge: Number(charge) || 0 })),
  })
  const done = () => { setDirty(false); qc.invalidateQueries({ queryKey: ['room-lists', tenantId] }); qc.invalidateQueries({ queryKey: ['settlement-preview', tenantId] }) }
  const save = useMutation({
    mutationFn: (send) => roomListApi.save(tenantId, kind, { ...body(), send }),
    onSuccess: (_, send) => { toast.success(send ? 'Sent to the resident to check.' : 'Saved.'); setAsk(false); done() },
    onError: (e) => { setAsk(false); fail(e) },
  })
  // A photo belongs to a saved row, so what is typed is saved first.
  const photo = useMutation({
    mutationFn: async ({ item, file }) => {
      if (dirty) await roomListApi.save(tenantId, kind, { ...body(), send: false })
      return roomListApi.photo(tenantId, kind, item._id, file)
    },
    onSuccess: () => { toast.success('Photo saved.'); done() },
    onError: fail,
  })

  if (query.isLoading || (data && !items)) return <Skeleton className="h-96 w-full" />
  if (query.isError) return <ErrorState message={query.error.message} onRetry={query.refetch} />
  const { tenant } = query.data
  const { list, closed, before } = data
  const state = list && STATES[list.status]
  const editable = can(user, PERMISSIONS.EDIT_TENANTS) && !closed && list?.status !== 'AGREED'
  const photoUrl = (id) => roomListApi.photoUrl(tenantId, kind, id, list?.revision)
  const change = (next) => { setDirty(true); setItems(next) }
  const total = items.reduce((sum, i) => sum + (i.own ? 0 : Number(i.charge) || 0), 0)
  const ready = items.length > 0 && items.every((i) => i.name.trim().length >= 2)
  const other = kind === 'IN' ? ['out', 'List at leaving'] : ['in', 'List at move-in']

  return (
    <div className="mx-auto grid max-w-3xl grid-cols-1 gap-4">
      <PageHeader
        title={TITLES[kind]}
        description={tenant.name}
        actions={<>
          <Link to={`/tenants/${tenantId}`}><Button variant="secondary">Resident</Button></Link>
          {kind === 'OUT' || tenant.status !== 'ACTIVE' ? <Link to={`/tenants/${tenantId}/room-list/${other[0]}`}><Button variant="secondary">{other[1]}</Button></Link> : null}
        </>}
      />
      {state ? (
        <Card className="grid gap-2 p-4">
          <Badge tone={state[0]}>{state[1]}</Badge>
          {list.status === 'WRONG' ? <p className="break-words text-ink-950">“{list.residentNote}”</p> : null}
          <p className="text-sm text-ink-600">{list.status === 'AGREED' ? `Agreed on ${formatDateTime(list.answeredAt)}. It cannot be changed now.` : `Saved by ${list.savedByName || 'the team'} on ${formatDateTime(list.updatedAt)}`}</p>
        </Card>
      ) : null}
      {closed && list?.status !== 'AGREED' ? <p className="text-sm text-ink-600">{closed}</p> : null}

      {editable ? (
        <>
          {items.map((item, i) => (
            <ItemForm key={item.key} item={item} leaving={kind === 'OUT'} photoUrl={photoUrl} uploading={photo.isPending}
              before={(before || []).find((b) => b.name.toLowerCase() === item.name.trim().toLowerCase())}
              onChange={(next) => change(items.map((x, k) => (k === i ? next : x)))}
              onRemove={() => change(items.filter((_, k) => k !== i))}
              onPhoto={(file) => photo.mutate({ item, file })} />
          ))}
          <Button variant="secondary" disabled={items.length >= 40} onClick={() => change([...items, withKey({ name: '', count: 1, condition: 'GOOD', note: '', own: false, charge: 0 })])}><Plus size={16} aria-hidden="true" /> Add a thing</Button>
          {kind === 'OUT' ? <Card className="flex items-center justify-between gap-3 p-4"><span className="font-medium text-ink-950">Taken from the security</span><strong className="tabular text-xl text-ink-950">{formatINR(total)}</strong></Card> : null}
          {items.some((i) => !i._id) ? <p className="text-sm text-ink-600">Save the list to add photos.</p> : null}
          <div className="flex flex-wrap justify-end gap-2 max-sm:[&>button]:flex-1">
            <Button variant="secondary" loading={save.isPending && !save.variables} disabled={!ready || save.isPending} onClick={() => save.mutate(false)}>Save</Button>
            <Button disabled={!ready || save.isPending} onClick={() => setAsk(true)}>Save and send</Button>
          </div>
        </>
      ) : list ? (
        <Card className="px-5 py-2">
          <ItemRows items={list.items} photoUrl={photoUrl} charges={kind === 'OUT'} />
          {kind === 'OUT' ? <p className="flex justify-between gap-3 border-t border-line py-3 font-semibold text-ink-950"><span>Taken from the security</span><span className="tabular">{formatINR(list.total)}</span></p> : null}
        </Card>
      ) : <EmptyState title="No list yet" description={closed || 'The list of things in the room has not been made.'} />}
      <ConfirmDialog open={ask} title="Send it to the resident?" description="They see it in the app and by their private link, and agree or say what is wrong. After they agree it cannot be changed." confirmLabel="Send" loading={save.isPending} onClose={() => setAsk(false)} onConfirm={() => save.mutate(true)} />
    </div>
  )
}

// The resident's side, in the app and by private link.
export function ResidentRoomLists({ api }) {
  const qc = useQueryClient()
  const key = ['my-room-lists', api.base]
  const query = useQuery({ queryKey: key, queryFn: api.roomLists, retry: false, refetchOnWindowFocus: false })
  const [wrong, setWrong] = useState(null)
  const [note, setNote] = useState('')
  const [agreeing, setAgreeing] = useState(null)
  const answer = useMutation({
    mutationFn: ({ kind, ...body }) => api.answerRoomList(kind, body),
    onSuccess: () => { toast.success('Thank you.'); setWrong(null); setNote(''); setAgreeing(null); qc.invalidateQueries({ queryKey: key }) },
    onError: (e) => { setAgreeing(null); fail(e); query.refetch() },
  })
  if (query.isError) return <ErrorState message={query.error.message} onRetry={query.refetch} />
  return (query.data?.lists || []).map((list) => {
    const open = ['WAITING', 'WRONG'].includes(list.status)
    return (
      <Card key={list.kind} className={`p-5 ${list.status === 'WAITING' ? 'border-brand' : ''}`}>
        <h2 className="font-display text-xl text-ink-950">{list.title}</h2>
        <p className="mt-1 text-sm text-ink-600">
          {list.status === 'AGREED' ? `You agreed on ${formatDateTime(list.answeredAt)}.` : list.status === 'WRONG' ? `You told us: “${list.residentNote}”. We are checking it.` : 'Please check each thing. After you agree, the list cannot be changed.'}
        </p>
        <ItemRows items={list.items} photoUrl={(id) => api.roomPhotoUrl(list.kind, id, list.revision)} charges={list.kind === 'OUT'} />
        {list.kind === 'OUT' && list.total ? <p className="flex justify-between gap-3 border-t border-line py-3 font-semibold text-ink-950"><span>Taken from your security</span><span className="tabular">{formatINR(list.total)}</span></p> : null}
        {open && wrong !== list.kind ? (
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            <Button onClick={() => setAgreeing(list)}>Yes, this is right</Button>
            <Button variant="secondary" onClick={() => setWrong(list.kind)}>Something is wrong</Button>
          </div>
        ) : null}
        {open && wrong === list.kind ? (
          <form className="mt-3 grid gap-3" onSubmit={(e) => { e.preventDefault(); answer.mutate({ kind: list.kind, agree: false, note: note.trim(), revision: list.revision }) }}>
            <Field label="What is wrong?" htmlFor={`wrong-${list.kind}`}><Textarea id={`wrong-${list.kind}`} className="min-h-20" required maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
            <div className="flex justify-end gap-2"><Button variant="secondary" onClick={() => setWrong(null)}>Back</Button><Button type="submit" loading={answer.isPending} disabled={!note.trim()}>Send</Button></div>
          </form>
        ) : null}
        <ConfirmDialog open={agreeing?.kind === list.kind} title="Is everything right?" description={list.kind === 'OUT' && list.total ? `You agree that ${formatINR(list.total)} is taken from your security. This cannot be changed later.` : 'After this the list cannot be changed.'} confirmLabel="Yes, I agree" loading={answer.isPending} onClose={() => setAgreeing(null)} onConfirm={() => answer.mutate({ kind: list.kind, agree: true, revision: list.revision })} />
      </Card>
    )
  })
}
