// The owner adds an accountant, chooses their properties and switches the sign-in off.
import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
import { accountantApi } from '../../services/apis'
import { Badge, Button, Card, EmptyState, ErrorState, Field, Input, TableSkeleton } from '../../components/ui'
import { InviteShare } from '../../components/ui/InviteShare'
import { ConfirmDialog, Modal } from '../../components/modals/Modal'
import { useAuthStore } from '../../store/authStore'
import { toast } from '../../store/toastStore'
import { formatDate, formatDateTime } from '../../utils/format'
import { useSetup } from './shared'

const STATE = { INVITED: ['warning', 'Not joined yet'], ACTIVE: ['success', 'On'], OFF: ['danger', 'Switched off'] }

function Places({ value, onChange }) {
  const places = useSetup().data?.properties || []
  return (
    <fieldset><legend className="mb-1 text-[13px] font-semibold text-ink-800">Properties</legend>
      {places.map((p) => <label key={p._id} className="flex min-h-11 cursor-pointer items-center gap-3 text-sm text-ink-950"><input type="checkbox" className="h-5 w-5 accent-[var(--color-brand)]" checked={value.includes(p._id)} onChange={(e) => onChange(e.target.checked ? [...value, p._id] : value.filter((x) => x !== p._id))} />{p.name}</label>)}
    </fieldset>
  )
}

function AddModal({ onClose, onDone }) {
  const [form, setForm] = useState({ name: '', phone: '', email: '', propertyIds: [] })
  const save = useMutation({ mutationFn: () => accountantApi.add(form), onSuccess: onDone, onError: (e) => toast.error(e.errors?.[0]?.message || e.message) })
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value })
  return (
    <Modal open onClose={onClose} title="Add an accountant" footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={save.isPending} disabled={!form.name.trim() || form.phone.trim().length < 10 || !form.propertyIds.length} onClick={() => save.mutate()}>Create the link</Button></>}>
      <div className="grid gap-4">
        <p className="text-sm text-ink-600">They can check expenses, count cash and ask questions. They can never change an amount, and never see residents’ papers or settings.</p>
        <Field label="Name" required><Input value={form.name} onChange={set('name')} /></Field>
        <Field label="Mobile number" required><Input inputMode="tel" value={form.phone} onChange={set('phone')} /></Field>
        <Field label="E-mail"><Input type="email" value={form.email} onChange={set('email')} /></Field>
        <Places value={form.propertyIds} onChange={(propertyIds) => setForm({ ...form, propertyIds })} />
      </div>
    </Modal>
  )
}

function PlacesModal({ person, onClose, onDone }) {
  const [ids, setIds] = useState(person.properties.map((p) => p._id))
  const save = useMutation({ mutationFn: () => accountantApi.setProperties(person._id, ids), onSuccess: () => { toast.success('Properties saved.'); onDone() }, onError: (e) => toast.error(e.message) })
  return <Modal open onClose={onClose} title={`Properties of ${person.name}`} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={save.isPending} disabled={!ids.length} onClick={() => save.mutate()}>Save</Button></>}><Places value={ids} onChange={setIds} /></Modal>
}

export function AccountantManage() {
  const qc = useQueryClient()
  const user = useAuthStore((s) => s.user)
  const [adding, setAdding] = useState(false)
  const [shared, setShared] = useState(null)
  const [editing, setEditing] = useState(null)
  const [asking, setAsking] = useState(null)
  const query = useQuery({ queryKey: ['accountants'], queryFn: accountantApi.list })
  const refresh = () => qc.invalidateQueries({ queryKey: ['accountants'] })
  const fail = (e) => { toast.error(e.message); refresh() }
  const link = useMutation({ mutationFn: accountantApi.link, onSuccess: (data) => { setShared(data); refresh() }, onError: fail })
  const act = useMutation({ mutationFn: ({ person, what }) => (what === 'remove' ? accountantApi.remove(person._id) : accountantApi.setOn(person._id, what === 'on')), onSuccess: () => { toast.success('Done.'); setAsking(null); refresh() }, onError: (e) => { setAsking(null); fail(e) } })
  const people = query.data || []
  return (
    <div>
      <div className="mb-4 flex justify-end"><Button onClick={() => setAdding(true)}><Plus size={16} aria-hidden="true" /> Add accountant</Button></div>
      {query.isLoading ? <TableSkeleton rows={2} /> : null}
      {query.isError ? <ErrorState message={query.error.message} onRetry={query.refetch} /> : null}
      {query.data && !people.length ? <EmptyState title="No accountant yet" description="Add one to have expenses checked and cash counted. They get a private link to choose their password." /> : null}
      <div className="grid items-start gap-4 lg:grid-cols-2">
        {people.map((p) => (
          <Card key={p._id} className="p-5">
            <div className="flex flex-wrap items-start justify-between gap-2"><div className="min-w-0"><h2 className="font-display text-xl text-ink-950">{p.name}</h2><p className="break-words text-sm text-ink-600">{[p.phone, p.email].filter(Boolean).join(' · ')}</p></div><Badge tone={STATE[p.state][0]}>{STATE[p.state][1]}</Badge></div>
            <p className="mt-2 text-sm text-ink-950">{p.properties.map((x) => x.name).join(', ')}</p>
            <p className="mt-1 text-xs text-ink-600">{p.linkExpiresAt ? (new Date(p.linkExpiresAt) > new Date() ? `The link works until ${formatDateTime(p.linkExpiresAt)}` : `The link ran out on ${formatDate(p.linkExpiresAt)}`) : p.lastLoginAt ? `Last sign-in ${formatDateTime(p.lastLoginAt)}` : 'Has not signed in yet'}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              {p.state !== 'OFF' ? <Button variant="secondary" loading={link.isPending && link.variables === p._id} onClick={() => link.mutate(p._id)}>New link</Button> : null}
              <Button variant="secondary" onClick={() => setEditing(p)}>Properties</Button>
              {p.state === 'INVITED' ? <Button variant="secondary" onClick={() => setAsking({ person: p, what: 'remove' })}>Remove</Button> : <Button variant="secondary" onClick={() => setAsking({ person: p, what: p.state === 'OFF' ? 'on' : 'off' })}>{p.state === 'OFF' ? 'Switch on' : 'Switch off'}</Button>}
            </div>
          </Card>
        ))}
      </div>
      {adding ? <AddModal onClose={() => setAdding(false)} onDone={(data) => { setAdding(false); setShared(data); refresh() }} /> : null}
      {editing ? <PlacesModal person={editing} onClose={() => setEditing(null)} onDone={() => { setEditing(null); refresh() }} /> : null}
      {shared ? (
        <Modal open onClose={() => setShared(null)} title={`Link for ${shared.accountant.name}`} footer={<Button onClick={() => setShared(null)}>Done</Button>}>
          <InviteShare link={shared.invitationLink} name={shared.accountant.name} phone={shared.accountant.phone} role="an accountant" property={shared.properties.join(', ')} inviter={user?.name} />
          <p className="mt-3 text-xs text-ink-600">It works for 3 days and only once. Any link sent before no longer works.</p>
        </Modal>
      ) : null}
      <ConfirmDialog
        open={Boolean(asking)} onClose={() => setAsking(null)} loading={act.isPending} danger={asking?.what !== 'on'} onConfirm={() => act.mutate(asking)}
        title={asking?.what === 'remove' ? 'Remove this invitation?' : asking?.what === 'on' ? 'Switch the sign-in on?' : 'Switch the sign-in off?'} confirmLabel={asking?.what === 'remove' ? 'Remove' : asking?.what === 'on' ? 'Switch on' : 'Switch off'}
        description={asking?.what === 'remove' ? 'Nobody used it yet. The link stops working.' : asking?.what === 'on' ? `${asking?.person.name} can sign in again with the same password.` : `${asking?.person.name} is signed out at once. What they checked and asked stays.`}
      />
    </div>
  )
}
