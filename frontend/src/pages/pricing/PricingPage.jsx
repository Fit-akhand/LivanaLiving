import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus, X } from 'lucide-react'
import { pricingApi, propertyApi } from '../../services/apis'
import { Badge, Button, Card, EmptyState, ErrorState, Field, Input, PageHeader, Select, TableSkeleton } from '../../components/ui'
import { Modal } from '../../components/modals/Modal'
import { usePropertyStore } from '../../store/propertyStore'
import { toast } from '../../store/toastStore'
import { asArray } from '../../utils/collections'
import { formatDate, formatINR } from '../../utils/format'
import { depositText, priceText } from '../../utils/pricing'

const TYPE = { SINGLE: 'Single', DOUBLE: 'Twin', TRIPLE: 'Triple', DORMITORY: 'Dormitory' }
const fail = (e) => toast.error(e.errors?.[0]?.message || e.message)

const toForm = (offer) => ({
  monthlyPrice: offer?.monthlyPrice ?? '',
  deposit: offer?.deposit ?? '',
  facilities: offer?.facilities || [],
})
const toBody = (form) => ({
  monthlyPrice: form.monthlyPrice === '' ? null : Number(form.monthlyPrice),
  deposit: form.deposit === '' ? null : Number(form.deposit),
  facilities: form.facilities,
})

// Tick the suggestions or type your own.
function FacilityEditor({ value, onChange, presets }) {
  const [custom, setCustom] = useState('')
  const has = (name) => value.some((v) => v.toLowerCase() === name.toLowerCase())
  const toggle = (name) => onChange(has(name) ? value.filter((v) => v.toLowerCase() !== name.toLowerCase()) : [...value, name])
  const add = () => {
    const name = custom.trim()
    if (name && !has(name)) onChange([...value, name])
    setCustom('')
  }
  const own = value.filter((v) => !presets.some((p) => p.toLowerCase() === v.toLowerCase()))
  const chip = (on) => `inline-flex min-h-11 items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm transition ${on ? 'border-brand bg-brand text-white' : 'border-line text-ink-700 hover:border-brand'}`

  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap gap-2">
        {presets.map((name) => <button key={name} type="button" aria-pressed={has(name)} onClick={() => toggle(name)} className={chip(has(name))}>{name}</button>)}
        {own.map((name) => <button key={name} type="button" aria-pressed="true" aria-label={`Remove ${name}`} onClick={() => toggle(name)} className={chip(true)}>{name}<X size={14} aria-hidden="true" /></button>)}
      </div>
      <div className="flex gap-2">
        <Input value={custom} maxLength={40} aria-label="Add your own facility" placeholder="Add your own, for example Gym" onChange={(e) => setCustom(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add() } }} />
        <Button variant="secondary" size="lg" disabled={!custom.trim()} onClick={add}><Plus size={16} /> Add</Button>
      </div>
    </div>
  )
}

function Amounts({ form, setForm, room = false }) {
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value })
  return (
    <div className="grid items-start gap-3 sm:grid-cols-2">
      <Field label="Monthly price per bed (₹)" hint={room ? 'Empty: same as the property' : 'Empty: shown as “Ask for price”'}>
        <Input type="number" inputMode="numeric" min="1" step="1" value={form.monthlyPrice} onChange={set('monthlyPrice')} placeholder={room ? 'Same as property' : 'Ask for price'} />
      </Field>
      <Field label="Security deposit (₹)" hint={room ? 'Empty: same as the property' : 'Enter 0 if there is no deposit'}>
        <Input type="number" inputMode="numeric" min="0" step="1" value={form.deposit} onChange={set('deposit')} placeholder={room ? 'Same as property' : 'Not given'} />
      </Field>
    </div>
  )
}

function RoomModal({ room, presets, onClose, onSaved }) {
  const [form, setForm] = useState(() => toForm(room.offer))
  const [ownList, setOwnList] = useState(room.offer.facilities.length > 0)
  const save = useMutation({
    mutationFn: (body) => pricingApi.saveRoom(room._id, body),
    onSuccess: (data) => { toast.success('Room saved. Rent of current residents is unchanged.'); onSaved(data); onClose() },
    onError: fail,
  })
  const submit = (e) => { e.preventDefault(); save.mutate(toBody({ ...form, facilities: ownList ? form.facilities : [] })) }

  return (
    <Modal open wide title={`Room ${room.roomNumber}`} onClose={onClose} footer={<><Button variant="secondary" onClick={() => save.mutate({ monthlyPrice: null, deposit: null, facilities: [] })} disabled={save.isPending}>Same as property</Button><Button type="submit" form="room-offer" loading={save.isPending}>Save room</Button></>}>
      <form id="room-offer" className="grid gap-4" onSubmit={submit}>
        <Amounts form={form} setForm={setForm} room />
        <label className="flex items-start gap-2.5 text-sm text-ink-800">
          <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--color-brand)]" checked={ownList} onChange={(e) => { setOwnList(e.target.checked); if (e.target.checked && !form.facilities.length) setForm({ ...form, facilities: room.effective.facilities }) }} />
          <span>This room has different facilities</span>
        </label>
        {ownList ? <FacilityEditor presets={presets} value={form.facilities} onChange={(facilities) => setForm({ ...form, facilities })} /> : null}
      </form>
    </Modal>
  )
}

// Saving a price never changes what current residents pay. Here the owner can choose who moves to the new
// price, and has to confirm it.
function CurrentResidents({ propertyId, version, onChanged }) {
  const qc = useQueryClient()
  const key = ['pricing-residents', propertyId, version]
  const query = useQuery({ queryKey: key, queryFn: () => pricingApi.residents(propertyId) })
  const [picked, setPicked] = useState([])
  const [confirming, setConfirming] = useState(false)
  useEffect(() => { setPicked([]) }, [propertyId, version])
  const rows = asArray(query.data)
  const chosen = rows.filter((r) => picked.includes(r.planId))
  const apply = useMutation({
    mutationFn: () => pricingApi.applyRent(propertyId, chosen.map((r) => ({ planId: r.planId, currentRent: r.currentRent, newRent: r.listedPrice }))),
    onSuccess: (data) => { toast.success(`Rent changed for ${data.changed} resident${data.changed === 1 ? '' : 's'}.`); setConfirming(false); setPicked([]); onChanged() },
    onError: (e) => { fail(e); setConfirming(false); qc.invalidateQueries({ queryKey: key }) },
  })
  if (!rows.length) return null
  const all = picked.length === rows.length

  return (
    <Card className="grid gap-3 p-5">
      <div>
        <h2 className="text-xl font-semibold text-ink-950">Residents paying a different amount</h2>
        <p className="text-sm text-ink-600">Their rent stays as it is. Tick only the residents who have agreed to the listed price.</p>
      </div>
      <label className="flex items-center gap-2.5 text-sm font-semibold text-ink-800">
        <input type="checkbox" className="h-4 w-4 accent-[var(--color-brand)]" checked={all} onChange={() => setPicked(all ? [] : rows.map((r) => r.planId))} /> Select all {rows.length}
      </label>
      <ul className="max-h-96 divide-y divide-line overflow-y-auto pr-1">
        {rows.map((r) => (
          <li key={r.planId}>
            <label className="flex items-center gap-3 py-3">
              <input type="checkbox" className="h-4 w-4 shrink-0 accent-[var(--color-brand)]" checked={picked.includes(r.planId)} onChange={(e) => setPicked(e.target.checked ? [...picked, r.planId] : picked.filter((id) => id !== r.planId))} />
              <span className="min-w-0 flex-1"><span className="block font-semibold text-ink-950">{r.name}</span><span className="text-xs text-ink-600">Room {r.roomNumber}{r.bedNumber ? ` · Bed ${r.bedNumber}` : ''}</span></span>
              <span className="tabular text-right text-sm"><span className="block text-ink-600">Now {formatINR(r.currentRent)}</span><span className="font-semibold text-ink-950">Listed {formatINR(r.listedPrice)}</span></span>
            </label>
          </li>
        ))}
      </ul>
      <div><Button disabled={!chosen.length} onClick={() => setConfirming(true)}>Change rent for {chosen.length || 'selected'}</Button></div>
      <Modal open={confirming} title="Confirm the new rent" onClose={() => setConfirming(false)} footer={<><Button variant="secondary" onClick={() => setConfirming(false)}>Cancel</Button><Button loading={apply.isPending} onClick={() => apply.mutate()}>Yes, change the rent</Button></>}>
        <p className="text-sm text-ink-700">Rent bills already made stay the same. The new amount is used from the next bill that is created.</p>
        <ul className="mt-3 divide-y divide-line text-sm">
          {chosen.map((r) => <li key={r.planId} className="flex justify-between gap-3 py-2"><span>{r.name} · Room {r.roomNumber}</span><span className="tabular font-semibold">{formatINR(r.currentRent)} → {formatINR(r.listedPrice)}</span></li>)}
        </ul>
      </Modal>
    </Card>
  )
}

const describe = (value) =>
  value.billingMonth
    ? `${value.billingMonth.split('-').reverse().join('/')} ${formatINR(value.amount)}${value.note ? ` (${value.note})` : ''}`
    : value.monthlyRent !== undefined
    ? formatINR(value.monthlyRent)
    : [value.monthlyPrice ? formatINR(value.monthlyPrice) : 'no price', `deposit ${value.deposit === null ? 'not given' : formatINR(value.deposit)}`, `${value.facilities?.length || 0} facilities`].join(', ')

function History({ rows }) {
  if (!rows?.length) return null
  return (
    <Card className="p-5">
      <h2 className="text-xl font-semibold text-ink-950">Change record</h2>
      <ul className="mt-2 max-h-80 divide-y divide-line overflow-y-auto text-sm">
        {rows.map((h) => (
          <li key={h._id} className="py-2.5">
            <p className="font-semibold text-ink-950">{h.kind === 'PROPERTY' ? 'Property' : h.kind === 'ROOM' ? `Room ${h.roomNumber}` : `${h.tenantName} · rent`}</p>
            <p className="text-ink-700">{describe(h.before)} → {describe(h.after)}</p>
            <p className="text-xs text-ink-500">{formatDate(h.createdAt)} · {h.changedByName}</p>
          </li>
        ))}
      </ul>
    </Card>
  )
}

function PropertyPricing({ propertyId }) {
  const qc = useQueryClient()
  const key = ['pricing', propertyId]
  const query = useQuery({ queryKey: key, queryFn: () => pricingApi.get(propertyId), refetchOnWindowFocus: false })
  const [form, setForm] = useState(null)
  const [room, setRoom] = useState(null)
  const [version, setVersion] = useState(0)
  const savedOffer = JSON.stringify(query.data?.offer || null)
  useEffect(() => { if (query.data) setForm(toForm(query.data.offer)) }, [savedOffer]) // eslint-disable-line react-hooks/exhaustive-deps
  const refreshAll = (data) => {
    if (data) qc.setQueryData(key, data)
    setVersion((v) => v + 1)
    qc.invalidateQueries({ queryKey: ['bed-options'] })
    qc.invalidateQueries({ queryKey: ['properties'] })
  }
  const save = useMutation({
    mutationFn: () => pricingApi.saveProperty(propertyId, toBody(form)),
    onSuccess: (data) => { toast.success('Saved. Rent of current residents is unchanged.'); refreshAll(data) },
    onError: fail,
  })

  if (query.isError) return <ErrorState message={query.error.message} onRetry={query.refetch} />
  if (!form) return <TableSkeleton rows={5} />
  const { rooms, presets } = query.data

  return (
    <div className="grid gap-4">
      <Card className="p-5">
        <form className="grid gap-5" onSubmit={(e) => { e.preventDefault(); save.mutate() }}>
          <div>
            <h2 className="text-xl font-semibold text-ink-950">For the whole property</h2>
            <p className="text-sm text-ink-600">Used for every room that has nothing different.</p>
          </div>
          <Amounts form={form} setForm={setForm} />
          <div>
            <p className="mb-2 text-[13px] font-semibold text-ink-800">Facilities included</p>
            <FacilityEditor presets={presets} value={form.facilities} onChange={(facilities) => setForm({ ...form, facilities })} />
          </div>
          <div><Button type="submit" loading={save.isPending}>Save property</Button></div>
        </form>
      </Card>

      <CurrentResidents propertyId={propertyId} version={version} onChanged={() => { qc.invalidateQueries({ queryKey: key }); setVersion((v) => v + 1) }} />

      <Card className="p-5">
        <h2 className="text-xl font-semibold text-ink-950">Rooms</h2>
        {!rooms.length ? <p className="mt-2 text-sm text-ink-600">This property has no rooms yet.</p> : null}
        <ul className="mt-2 divide-y divide-line">
          {rooms.map((r) => {
            const own = r.effective.priceSource === 'ROOM' || r.effective.depositSource === 'ROOM' || r.effective.facilitiesSource === 'ROOM'
            return (
              <li key={r._id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-2 font-semibold text-ink-950">Room {r.roomNumber} <span className="text-xs font-normal text-ink-600">{TYPE[r.type] || r.type}</span>{own ? <Badge tone="info">Different</Badge> : null}</p>
                  <p className="tabular text-sm text-ink-700">{priceText(r.effective.monthlyPrice)} · Deposit: {depositText(r.effective.deposit)}</p>
                  {r.effective.facilitiesSource === 'ROOM' ? <p className="text-xs text-ink-600">{r.effective.facilities.join(' · ')}</p> : null}
                </div>
                <Button size="sm" variant="secondary" onClick={() => setRoom(r)}>Change</Button>
              </li>
            )
          })}
        </ul>
      </Card>

      <History rows={query.data.history} />
      {room ? <RoomModal room={room} presets={presets} onClose={() => setRoom(null)} onSaved={refreshAll} /> : null}
    </div>
  )
}

export function PricingPage() {
  const properties = useQuery({ queryKey: ['properties'], queryFn: propertyApi.list })
  const list = asArray(properties.data).filter((p) => p.status !== 'INACTIVE')
  const current = usePropertyStore((s) => s.currentPropertyId)
  const [chosen, setChosen] = useState('')
  const propertyId = [chosen, current].find((id) => list.some((p) => p._id === id)) || list[0]?._id || ''

  return (
    <div>
      <PageHeader title="Prices & facilities" description="Price per bed per month, security deposit and what is included. Only the owner can change these." />
      {properties.isLoading ? <TableSkeleton rows={4} /> : null}
      {properties.isError ? <ErrorState message={properties.error.message} onRetry={properties.refetch} /> : null}
      {properties.data && !list.length ? (
        <EmptyState
          title="Add a property first"
          description="Create your first property and rooms before setting monthly prices and facilities."
          action={<Link to="/properties/new"><Button><Plus size={16} /> Add property</Button></Link>}
        />
      ) : null}
      {propertyId ? (
        <div className="grid gap-4">
          <Field label="Property" htmlFor="price-property">
            <Select id="price-property" value={propertyId} onChange={(e) => setChosen(e.target.value)} className="sm:max-w-md">
              {list.map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}
            </Select>
          </Field>
          <PropertyPricing key={propertyId} propertyId={propertyId} />
        </div>
      ) : null}
    </div>
  )
}
