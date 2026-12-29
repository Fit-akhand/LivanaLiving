import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Download, FileSpreadsheet } from 'lucide-react'
import { importApi, propertyApi } from '../../services/apis'
import { Badge, Button, Card, ErrorState, Field, FilterPills, PageHeader, Select } from '../../components/ui'
import { toast } from '../../store/toastStore'
import { usePropertyStore } from '../../store/propertyStore'
import { asArray } from '../../utils/collections'

const WHO = [['room', 'Room'], ['bed', 'Bed'], ['phone', 'Mobile'], ['shiftedOn', 'Shifted on'], ['rent', 'Rent'], ['dueFrom', 'Rent due from'], ['received', 'Security received'], ['full', 'Full security']]
const showDay = (value) => value.replace(/^(\d{4})-(\d\d)-(\d\d)$/, '$3/$2/$1')

function Row({ row, answer }) {
  const mistakes = answer?.reason ? [answer.reason] : row.errors
  const [tone, text] = answer?.added ? ['success', 'Added'] : row.already ? ['neutral', 'Already here'] : mistakes.length ? ['danger', 'Left out'] : ['info', 'Ready']
  return (
    <li className="py-3">
      <div className="flex items-start justify-between gap-3">
        <p className="min-w-0 break-words font-medium text-ink-950"><span className="font-normal text-ink-600">Row {row.line} · </span>{answer?.added ? <Link className="text-brand hover:underline" to={`/tenants/${answer.tenantId}`}>{row.cells.name}</Link> : row.cells.name || 'No name'}</p>
        <Badge tone={tone}>{text}</Badge>
      </div>
      <p className="mt-0.5 break-words text-sm text-ink-600">{WHO.filter(([key]) => row.cells[key]).map(([key, label]) => `${label} ${showDay(row.cells[key])}`).join(' · ')}</p>
      {answer?.added ? null : mistakes.map((m) => <p key={m} className={`mt-1 text-sm ${row.already ? 'text-ink-600' : 'text-danger'}`}>{m}</p>)}
    </li>
  )
}

export function ImportPage() {
  const qc = useQueryClient()
  const current = usePropertyStore((s) => s.currentPropertyId)
  const properties = useQuery({ queryKey: ['properties'], queryFn: propertyApi.list })
  const list = asArray(properties.data)
  const [chosen, setChosen] = useState('')
  const propertyId = chosen || current || (list.length === 1 ? list[0]._id : '')
  const [busy, setBusy] = useState('')
  const [checked, setChecked] = useState(null) // { fileName, propertyId, rows, atOnce }
  const [answers, setAnswers] = useState({})
  const [show, setShow] = useState('ALL')
  const [stopped, setStopped] = useState('')

  const work = (name, action) => async (...args) => {
    setBusy(name)
    try { await action(...args) } catch (e) { toast.error(e.errors?.[0]?.message || e.message) } finally { setBusy('') }
  }
  const download = work('download', () => importApi.template(propertyId))
  const check = work('check', async (file) => {
    setChecked(null)
    setAnswers({})
    setStopped('')
    const result = await importApi.check(propertyId, file)
    setChecked({ ...result, fileName: file.name, propertyId })
    setShow('ALL')
  })

  const rows = checked?.rows || []
  const good = rows.filter((r) => !r.errors.length)
  const left = good.filter((r) => !answers[r.line])
  const added = Object.values(answers).filter((a) => a.added).length
  const outOf = rows.filter((r) => (answers[r.line] ? !answers[r.line].added : r.errors.length))

  // 25 at a time. If the connection breaks, what was added stays and the rest can be sent again.
  const add = work('add', async () => {
    setStopped('')
    try {
      for (let i = 0; i < left.length; i += checked.atOnce) {
        const { results } = await importApi.add(checked.propertyId, left.slice(i, i + checked.atOnce).map(({ line, cells }) => ({ line, cells })))
        setAnswers((old) => ({ ...old, ...Object.fromEntries(results.map((r) => [r.line, r])) }))
      }
    } catch (e) {
      setStopped(`${e.message} Those marked Added are saved. Press Add again for the rest: nobody is added twice.`)
    } finally {
      ['tenants', 'allocations', 'rooms', 'beds', 'rent-dues', 'rent-plans', 'deposits', 'dashboard'].forEach((key) => qc.invalidateQueries({ queryKey: [key] }))
    }
  })
  const shown = show === 'WRONG' ? outOf : show === 'GOOD' ? rows.filter((r) => !outOf.includes(r)) : rows

  return (
    <div className="mx-auto grid max-w-3xl grid-cols-1 gap-4">
      <PageHeader title="Add residents from Excel" description="For people who already live here. You see every row before anything is saved." />
      {properties.isError ? <ErrorState message={properties.error.message} onRetry={properties.refetch} /> : null}
      <Card className="grid gap-4 p-5">
        <Field label="Property" htmlFor="place">
          <Select id="place" value={propertyId} disabled={Boolean(busy)} onChange={(e) => { setChosen(e.target.value); setChecked(null); setAnswers({}) }}>
            <option value="">Choose a property…</option>
            {list.map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}
          </Select>
        </Field>
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
          <div className="min-w-0 flex-1 basis-56"><p className="font-medium text-ink-950">1. Download the sheet</p><p className="text-sm text-ink-600">Your free beds are already in it. The second page explains each column.</p></div>
          <Button variant="secondary" disabled={!propertyId} loading={busy === 'download'} onClick={download}><Download size={16} aria-hidden="true" /> Download</Button>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
          <div className="min-w-0 flex-1 basis-56"><p className="font-medium text-ink-950">2. Fill it and choose it</p><p className="text-sm text-ink-600">Excel (.xlsx) or CSV, up to 300 residents. Dates day first: 05/11/2026.</p></div>
          <label className={`inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl bg-brand px-4 text-sm font-medium text-white focus-within:ring-4 focus-within:ring-brand/30 ${!propertyId || busy ? 'pointer-events-none opacity-50' : ''}`}>
            <FileSpreadsheet size={16} aria-hidden="true" /> {busy === 'check' ? 'Reading…' : 'Choose the sheet'}
            <input type="file" accept=".xlsx,.csv" className="sr-only" disabled={!propertyId || Boolean(busy)} onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; if (file) check(file) }} />
          </label>
        </div>
      </Card>

      {checked ? (
        <Card className="p-5">
          <h2 className="break-words font-display text-xl text-ink-950">3. Check {checked.fileName}</h2>
          <p className="mt-1 text-sm text-ink-600" role="status">{added ? `${added} added, ${outOf.length} left out${left.length ? `, ${left.length} to go` : ''}.` : `${good.length} ready, ${outOf.length} will be left out.`}</p>
          {stopped ? <p className="mt-2 text-sm text-danger" role="alert">{stopped}</p> : null}
          <FilterPills className="mt-3" label="Rows" value={show} onChange={setShow} options={[{ value: 'ALL', label: `All (${rows.length})` }, { value: 'GOOD', label: `Good (${rows.length - outOf.length})` }, { value: 'WRONG', label: `Left out (${outOf.length})` }]} />
          <ul className="mt-2 divide-y divide-line">{shown.map((r) => <Row key={r.line} row={r} answer={answers[r.line]} />)}</ul>
          {shown.length ? null : <p className="py-4 text-sm text-ink-600">No rows here.</p>}
          {left.length ? <Button size="lg" className="mt-3 w-full" loading={busy === 'add'} onClick={add}>{busy === 'add' ? `Adding… ${Object.keys(answers).length} of ${good.length}` : `Add ${left.length} resident${left.length === 1 ? '' : 's'}`}</Button> : null}
          {added && !left.length ? <Link to="/tenants" className="mt-3 block"><Button size="lg" className="w-full">See the residents</Button></Link> : null}
        </Card>
      ) : null}
    </div>
  )
}
