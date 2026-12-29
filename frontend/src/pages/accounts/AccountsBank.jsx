// The bank statement beside the app: read the file on this device, then see what each line is.
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useMutation, useQuery } from '@tanstack/react-query'
import { ChevronDown, FileUp, Plus, Trash2 } from 'lucide-react'
import { accountsApi } from '../../services/apis'
import { Badge, Button, Card, EmptyState, ErrorState, Field, FilterPills, Input, Select, TableSkeleton, Textarea } from '../../components/ui'
import { DateInput } from '../../components/ui/DateInput'
import { LoadMore } from '../../components/tables/LoadMore'
import { ConfirmDialog, Modal } from '../../components/modals/Modal'
import { SumLines } from '../../components/money/MoneyRow'
import { toast } from '../../store/toastStore'
import { kindLabel, rowNote } from '../../utils/cash'
import { monthLabel, todayIndia } from '../../utils/dates'
import { formatDate, formatDateTime, formatINR } from '../../utils/format'
import { useSaveKey } from '../../utils/saveKey'
import { linesFrom, readRows, rememberWords, summaryOf, wordsOf } from '../../utils/statementFile'
import { usePages } from '../../utils/usePages'
import { AskModal, ScopePicker, useAccountant, useRefreshAccounts, useScope } from './shared'

const STATE = { MATCHED: ['success', 'Matched'], DIFFERENT: ['danger', 'Different amount'], EXPLAINED: ['info', 'Explained'], MISSING: ['warning', 'Not in the app'] }
const REASONS = {
  CASH_PUT_IN: 'Cash put in the bank', OWN_ACCOUNTS: 'Between own accounts', OWNER_MONEY: 'Owner’s own money', MONEY_BACK: 'Money that came back', INTEREST: 'Interest',
  BANK_CHARGE: 'Bank charge', CASH_TAKEN: 'Cash taken out', NOT_HOSTEL: 'Not of the hostel', OTHER: 'Something else',
}
const FILTERS = [['open', 'Open'], ['MATCHED', 'Matched'], ['EXPLAINED', 'Explained'], ['all', 'All'], ['unbanked', 'Not in the bank']]
const rupees = (n) => formatINR(n, { decimals: !Number.isInteger(n) })
const signed = (l) => `${l.out ? '−' : '+'} ${rupees(l.amount)}`

const Entry = ({ e }) => (e.hidden
  ? <span className="min-w-0 flex-1 text-sm text-ink-600">An entry of another property · {formatDate(e.day)}</span>
  : <span className="min-w-0 flex-1 break-words text-sm"><span className="block font-medium text-ink-950">{kindLabel(e)}{e.name ? ` · ${e.name}` : ''}</span><span className="block text-xs text-ink-600">{[formatDate(e.day), e.property, rowNote(e), e.ref ? `No. ${e.ref}` : 'No transaction number'].filter(Boolean).join(' · ')}</span></span>)
const Entries = ({ rows }) => <ul className="divide-y divide-line">{rows.map((e, i) => <li key={e.key || i} className="flex items-start justify-between gap-3 py-2"><Entry e={e} /><strong className="tabular shrink-0 text-sm text-ink-950">{rupees(e.amount)}</strong></li>)}</ul>

/* ------------------------------------------------------ reading a file */

function ReadModal({ accounts, onClose }) {
  const refresh = useRefreshAccounts()
  const { set } = useScope()
  const [saveKey, renewKey] = useSaveKey()
  const [accountId, setAccountId] = useState(accounts.length === 1 ? accounts[0]._id : '')
  const [found, setFound] = useState(null)
  const [days, setDays] = useState({ from: '', to: '' })
  const [error, setError] = useState('')
  const [reading, setReading] = useState(false)
  const read = async (event) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    setError(''); setFound(null); setReading(true)
    try {
      if (file.size > 10 * 1024 * 1024) throw new Error('This file is too big. Download fewer days.')
      const lines = linesFrom(await readRows(file))
      const sum = summaryOf(lines)
      setFound({ name: file.name, lines, sum })
      setDays({ from: sum.from, to: sum.to })
      renewKey()
    } catch (e) {
      setError(e.message || 'This file cannot be read.')
    } finally { setReading(false) }
  }
  const save = useMutation({
    mutationFn: () => accountsApi.saveStatement({ accountId, ...days, lines: found.lines.map(({ day, amount, out, refs }) => ({ day, amount, out, refs })) }, saveKey),
    onSuccess: ({ added, already }) => {
      rememberWords(accountId, found.lines)
      toast.success(`${added} ${added === 1 ? 'line' : 'lines'} added.${already ? ` ${already} were already there.` : ''}`)
      set({ month: found.sum.to.slice(0, 7) })
      refresh(); onClose()
    },
    onError: (e) => setError(e.message),
  })
  const bad = found && (!days.from || !days.to || days.from > found.sum.from || days.to < found.sum.to || days.to > todayIndia())
  return (
    <Modal open onClose={onClose} title="Read a bank statement" footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={save.isPending} disabled={!found || !accountId || bad} onClick={() => save.mutate()}>Save the lines</Button></>}>
      <div className="grid gap-4">
        <p className="text-sm text-ink-600">Choose the Excel or CSV file from net banking. It is read on this device and never uploaded. Only the day, amount, in or out, and transaction numbers are saved.</p>
        {accounts.length > 1 ? <Field label="Bank account" required><Select value={accountId} onChange={(e) => setAccountId(e.target.value)}><option value="">Choose</option>{accounts.map((a) => <option key={a._id} value={a._id}>{a.name}</option>)}</Select></Field> : <p className="text-sm text-ink-600">Account: <strong className="text-ink-950">{accounts[0]?.name}</strong></p>}
        <label className="flex min-h-14 cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-ink-400 px-4 text-sm font-semibold text-brand focus-within:ring-2 focus-within:ring-brand">
          <FileUp size={18} aria-hidden="true" />{reading ? 'Reading…' : found ? 'Choose another file' : 'Choose the file'}
          <input type="file" className="sr-only" accept=".xlsx,.xls,.csv,.txt,text/csv,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={read} />
        </label>
        {error ? <p role="alert" className="text-sm font-medium text-danger">{error}</p> : null}
        {found ? (
          <>
            <div>
              <p className="break-all text-sm font-semibold text-ink-950">{found.name}</p>
              <p className="text-xs text-ink-600">Compare these with the file before you save.</p>
              <dl className="mt-1 divide-y divide-line text-sm">
                {[['Lines', found.sum.count.toLocaleString('en-IN')], ['Money in', rupees(found.sum.moneyIn)], ['Money out', rupees(found.sum.moneyOut)]].map(([label, value]) => <div key={label} className="flex justify-between gap-3 py-2"><dt className="text-ink-600">{label}</dt><dd className="tabular font-semibold text-ink-950">{value}</dd></div>)}
              </dl>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Statement from"><DateInput value={days.from} max={found.sum.from} onChange={(e) => setDays({ ...days, from: e.target.value })} /></Field>
              <Field label="Statement to"><DateInput value={days.to} min={found.sum.to} max={todayIndia()} onChange={(e) => setDays({ ...days, to: e.target.value })} /></Field>
            </div>
            <p className="text-xs text-ink-600">If the statement is for the whole month, write its first and last day here, also when nothing happened on them.</p>
          </>
        ) : null}
      </div>
    </Modal>
  )
}

/* --------------------------------------------- accounts and statements */

function AccountModal({ account, onClose }) {
  const refresh = useRefreshAccounts()
  const [name, setName] = useState(account?.name || '')
  const done = (words) => ({ onSuccess: () => { toast.success(words); refresh(); onClose() }, onError: (e) => toast.error(e.message) })
  const save = useMutation({ mutationFn: () => (account ? accountsApi.changeBankAccount(account._id, { name }) : accountsApi.addBankAccount(name)), ...done('Saved.') })
  const turn = useMutation({ mutationFn: () => accountsApi.changeBankAccount(account._id, { on: !account.on }), ...done(account?.on ? 'Switched off.' : 'Switched on.') })
  return (
    <Modal open onClose={onClose} title={account ? 'Bank account' : 'Add a bank account'} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={save.isPending} disabled={name.trim().length < 2 || name.trim() === account?.name} onClick={() => save.mutate()}>Save</Button></>}>
      <div className="grid gap-4">
        <Field label="Name" required hint="Such as “Main account”. Never the account number."><Input maxLength={60} value={name} onChange={(e) => setName(e.target.value)} /></Field>
        {account ? <div><Button variant="secondary" loading={turn.isPending} onClick={() => turn.mutate()}>{account.on ? 'Switch off' : 'Switch on'}</Button><p className="mt-2 text-xs text-ink-600">{account.on ? 'Switch it off when it is no longer used. Its old lines stay.' : 'Switch it on to read statements for it again.'}</p></div> : null}
      </div>
    </Modal>
  )
}

function Accounts({ query, accountant }) {
  const refresh = useRefreshAccounts()
  const [reading, setReading] = useState(false)
  const [editing, setEditing] = useState(null)
  const [removing, setRemoving] = useState(null)
  const accounts = query.data?.accounts || []
  const on = accounts.filter((a) => a.on)
  const remove = useMutation({
    mutationFn: () => accountsApi.removeStatement(removing._id),
    onSuccess: ({ removed }) => { toast.success(`The statement was removed with ${removed} ${removed === 1 ? 'line' : 'lines'}.`); setRemoving(null); refresh() },
    onError: (e) => { toast.error(e.message); setRemoving(null); refresh() },
  })
  return (
    <Card className="mb-5 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-display text-xl text-ink-950">Statements</h2>
        <div className="flex flex-wrap gap-2">
          {!accountant ? <Button variant="secondary" onClick={() => setEditing({})}><Plus size={16} aria-hidden="true" />Add account</Button> : null}
          {on.length ? <Button onClick={() => setReading(true)}><FileUp size={16} aria-hidden="true" />Read a statement</Button> : null}
        </div>
      </div>
      {!accounts.length ? <p className="mt-2 text-sm text-ink-600">{accountant ? 'The owner has to add a bank account first.' : 'Add each bank account by a name, such as “Main account”. Then read its statement here.'}</p> : null}
      <ul className="mt-2 divide-y divide-line">
        {accounts.map((a) => (
          <li key={a._id} className="py-2">
            <div className="flex min-h-11 flex-wrap items-center justify-between gap-2"><span className="flex min-w-0 items-center gap-2 break-words font-semibold text-ink-950">{a.name}{a.on ? null : <Badge>Off</Badge>}</span>{!accountant ? <Button variant="ghost" onClick={() => setEditing(a)}>Change</Button> : null}</div>
            {a.statements.length ? (
              <details className="group">
                <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-2 text-sm text-ink-600"><span>{a.statements.length} {a.statements.length === 1 ? 'statement' : 'statements'} · latest {formatDate(a.statements[0].from)} to {formatDate(a.statements[0].to)}</span><ChevronDown size={18} className="shrink-0 transition group-open:rotate-180" aria-hidden="true" /></summary>
                <ul className="divide-y divide-line">{a.statements.map((s) => (
                  <li key={s._id} className="flex items-center justify-between gap-3 py-2 text-sm">
                    <span className="min-w-0"><span className="block font-medium text-ink-950">{formatDate(s.from)} to {formatDate(s.to)}</span><span className="block text-xs text-ink-600">{s.lines} lines · in {rupees(s.moneyIn)} · out {rupees(s.moneyOut)}{s.byName ? ` · ${s.byName}` : ''}</span></span>
                    <button type="button" aria-label={`Remove the statement ${formatDate(s.from)} to ${formatDate(s.to)}`} onClick={() => setRemoving(s)} className="grid h-11 w-11 shrink-0 place-items-center rounded-xl text-danger hover:bg-ink-50"><Trash2 size={18} aria-hidden="true" /></button>
                  </li>
                ))}</ul>
              </details>
            ) : <p className="text-sm text-ink-600">No statement yet.</p>}
          </li>
        ))}
      </ul>
      {reading ? <ReadModal accounts={on} onClose={() => setReading(false)} /> : null}
      {editing ? <AccountModal account={editing._id ? editing : null} onClose={() => setEditing(null)} /> : null}
      <ConfirmDialog open={Boolean(removing)} title="Remove this statement?" description="Its lines go, with what was chosen or explained on them. Entries of the app stay." confirmLabel="Remove" loading={remove.isPending} onConfirm={() => remove.mutate()} onClose={() => setRemoving(null)} />
    </Card>
  )
}

/* ------------------------------------------------------------ one line */

function Choose({ line, busy, onChoose }) {
  const query = useQuery({ queryKey: ['accounts', 'bank-choices', line._id], queryFn: () => accountsApi.bankChoices(line._id) })
  const [picked, setPicked] = useState([])
  const rows = query.data?.entries || []
  const total = Math.round(rows.filter((e) => picked.includes(e.key)).reduce((t, e) => t + e.amount, 0) * 100) / 100
  const left = Math.round((line.amount - total) * 100) / 100
  if (query.isLoading) return <TableSkeleton rows={3} />
  if (query.isError) return <ErrorState message={query.error.message} onRetry={query.refetch} />
  if (!rows.length) return <p className="text-sm text-ink-600">No free online entry within 15 days of this line.</p>
  return (
    <div>
      <p className="text-sm text-ink-600">Choose one or more. Together they must be {rupees(line.amount)}.</p>
      <ul className="mt-1 divide-y divide-line">{rows.map((e) => (
        <li key={e.key}><label className="flex min-h-12 cursor-pointer items-start gap-3 py-2"><input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0 accent-[var(--color-brand)]" checked={picked.includes(e.key)} onChange={() => setPicked((old) => (old.includes(e.key) ? old.filter((k) => k !== e.key) : [...old, e.key]))} /><Entry e={e} /><strong className="tabular shrink-0 text-sm text-ink-950">{rupees(e.amount)}</strong></label></li>
      ))}</ul>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3"><p className={`text-sm font-semibold ${left ? 'text-ink-600' : 'text-success'}`}>{left > 0 ? `${rupees(left)} left` : left < 0 ? `${rupees(-left)} too much` : 'Adds up'}</p><Button loading={busy} disabled={left !== 0 || !picked.length} onClick={() => onChoose(picked)}>Use these</Button></div>
    </div>
  )
}

function Explain({ line, busy, onSave }) {
  const [reason, setReason] = useState(line.explained?.reason || '')
  const [note, setNote] = useState(line.explained?.note || '')
  return (
    <div className="grid gap-3">
      <Field label="What is it?" required><Select value={reason} onChange={(e) => setReason(e.target.value)}><option value="">Choose</option>{Object.entries(REASONS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</Select></Field>
      <Field label="Note" required={reason === 'OTHER'}><Textarea rows={2} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      <div><Button loading={busy} disabled={!reason || (reason === 'OTHER' && !note.trim())} onClick={() => onSave({ reason, ...(note.trim() ? { note: note.trim() } : {}) })}>Save</Button></div>
    </div>
  )
}

function LineSheet({ line, accountant, onAsk, onClose }) {
  const refresh = useRefreshAccounts()
  const navigate = useNavigate()
  const [way, setWay] = useState('')
  const options = (words) => ({ onSuccess: () => { toast.success(words); refresh(); onClose() }, onError: (e) => { toast.error(e.message); refresh() } })
  const choose = useMutation({ mutationFn: (keys) => accountsApi.chooseBankEntries(line._id, keys), ...options('Matched.') })
  const explain = useMutation({ mutationFn: (body) => accountsApi.explainBankLine(line._id, body), ...options('Saved.') })
  const clear = useMutation({ mutationFn: () => accountsApi.clearBankLine(line._id), ...options('The answer was taken back.') })
  const said = wordsOf(line.key)
  const [tone, label] = STATE[line.state]
  const open = line.state === 'MISSING' || line.state === 'DIFFERENT'
  const record = () => navigate('/expenses/new', { state: { bank: { amount: line.amount, day: line.day, ref: line.refs[0] || '' } } })
  return (
    <Modal open onClose={onClose} title={`${rupees(line.amount)} ${line.out ? 'went out' : 'came in'}`}>
      <div className="flex flex-wrap items-center gap-2"><Badge tone={tone}>{label}</Badge>{line.questions ? <Badge tone="info">Question open</Badge> : null}</div>
      <p className="mt-2 text-sm text-ink-600">{formatDate(line.day)} · {line.account}{line.refs.length ? ` · No. ${line.refs.join(', ')}` : ' · No transaction number'}</p>
      {said ? <p className="mt-3 break-words rounded-xl border border-line bg-ink-50 p-3 text-sm text-ink-950">{said}<span className="mt-1 block text-xs text-ink-600">The bank’s words. Shown only until the app is closed.</span></p> : null}
      {line.reopened ? <p className="mt-3 text-sm font-medium text-warning">An entry chosen for this line was changed or removed, so it is open again.</p> : null}
      {line.explained ? <p className="mt-3 text-sm text-ink-950"><strong>{REASONS[line.explained.reason]}</strong>{line.explained.note ? `: ${line.explained.note}` : ''}</p> : null}
      {line.entries.length ? <div className="mt-3"><h3 className="text-sm font-semibold text-ink-950">In the app</h3><Entries rows={line.entries} />{line.state === 'DIFFERENT' ? <p className="text-sm font-medium text-danger">The app says {rupees(line.entriesTotal)}, the bank {rupees(line.amount)}. Correct the entry, or choose others.</p> : null}</div> : null}
      {line.likely.length ? <div className="mt-3"><h3 className="text-sm font-semibold text-ink-950">Maybe one of these</h3><ul className="divide-y divide-line">{line.likely.map((e) => <li key={e.key} className="flex items-center justify-between gap-3 py-2"><Entry e={e} /><Button variant="secondary" loading={choose.isPending} onClick={() => choose.mutate([e.key])}>This one</Button></li>)}</ul></div> : null}
      {line.answeredBy ? <p className="mt-3 text-xs text-ink-600">Answered by {line.answeredBy} · {formatDateTime(line.answeredAt)}</p> : null}
      <div className="mt-4 flex flex-wrap gap-2">
        {open ? <Button variant={way === 'choose' ? 'primary' : 'secondary'} onClick={() => setWay('choose')}>Choose entries</Button> : null}
        {line.state !== 'MATCHED' ? <Button variant={way === 'explain' ? 'primary' : 'secondary'} onClick={() => setWay('explain')}>{line.explained ? 'Change the reason' : 'Explain'}</Button> : null}
        {!accountant && open && line.out ? <Button variant="secondary" onClick={record}>Record the expense</Button> : null}
        {accountant ? <Button variant="secondary" onClick={onAsk}>Ask</Button> : null}
        {line.chosen || line.explained ? <Button variant="secondary" loading={clear.isPending} onClick={() => clear.mutate()}>Take back</Button> : null}
      </div>
      {way ? <div className="mt-4 border-t border-line pt-4">{way === 'choose' ? <Choose line={line} busy={choose.isPending} onChoose={(keys) => choose.mutate(keys)} /> : <Explain line={line} busy={explain.isPending} onSave={(body) => explain.mutate(body)} />}</div> : null}
    </Modal>
  )
}

/* ------------------------------------------------------------ the page */

function NotInBank({ month }) {
  const query = useQuery({ queryKey: ['accounts', 'bank-missing', month], queryFn: () => accountsApi.bankMissing({ month }) })
  const d = query.data
  if (query.isLoading) return <TableSkeleton rows={4} />
  if (query.isError) return <ErrorState message={query.error.message} onRetry={query.refetch} />
  return (
    <>
      <p className="mb-3 text-sm text-ink-600">Online entries of the app that are on no statement. Only days that every account has a statement for are looked at: {d.days} {d.days === 1 ? 'day' : 'days'} of {monthLabel(month)}.{d.uncovered.length ? ` Not the whole month yet: ${d.uncovered.join(', ')}.` : ''}</p>
      {d.rows.length ? <Card className="px-4 py-1"><Entries rows={d.rows} /></Card> : <EmptyState title={d.days ? 'Everything is in the bank' : 'Nothing to compare yet'} description={d.days ? 'Every online entry of these days is on a statement.' : 'Read a statement of every bank account for this month.'} />}
      {d.rows.length ? <div className="mt-3 sm:max-w-sm"><SumLines lines={[['Came in, not in the bank', d.total], ['Went out, not in the bank', d.totalOut]]} /></div> : null}
    </>
  )
}

function Lines({ filter, accounts }) {
  const accountant = useAccountant()
  const { month, params, set } = useScope()
  const account = accounts.some((a) => a._id === params.get('account')) ? params.get('account') : ''
  const [opened, setOpened] = useState(null)
  const [asking, setAsking] = useState(null)
  const scope = { month, ...(account ? { accountId: account } : {}) }
  const { query, rows, total, totals } = usePages(['accounts', 'bank-lines', scope, filter], (page) => accountsApi.bankLines({ ...scope, filter, page }))
  const all = totals.counts?.all
  return (
    <>
      {accounts.length > 1 ? <div className="mb-4 sm:max-w-xs"><Select aria-label="Bank account" value={account} onChange={(e) => set({ account: e.target.value })}><option value="">All bank accounts</option>{accounts.map((a) => <option key={a._id} value={a._id}>{a.name}</option>)}</Select></div> : null}
      {query.isLoading ? <TableSkeleton rows={6} /> : null}
      {query.isError ? <ErrorState message={query.error.message} onRetry={query.refetch} /> : null}
      {query.data && !rows.length ? <EmptyState title={all ? (filter === 'open' ? 'Nothing left open' : 'No lines here') : 'No bank lines'} description={all ? (filter === 'open' ? `Every bank line of ${monthLabel(month)} is matched or explained.` : 'Choose another filter.') : `Read a bank statement for ${monthLabel(month)} to begin.`} /> : null}
      {rows.length ? (
        <>
          <p className="mb-2 text-sm text-ink-600">In <strong className="tabular text-ink-950">{rupees(totals.in)}</strong> · Out <strong className="tabular text-ink-950">{rupees(totals.out)}</strong></p>
          <Card className="divide-y divide-line">
            {rows.map((l) => {
              const first = l.entries[0]
              return (
                <button key={l._id} type="button" onClick={() => setOpened(l)} className="block w-full px-4 py-3 text-left hover:bg-ink-50">
                  <span className="flex items-start justify-between gap-3">
                    <span className="min-w-0 break-words font-medium text-ink-950">{wordsOf(l.key) || (first && !first.hidden ? `${kindLabel(first)}${first.name ? ` · ${first.name}` : ''}` : l.explained ? REASONS[l.explained.reason] : l.refs[0] ? `No. ${l.refs[0]}` : 'No transaction number')}</span>
                    <strong className={`tabular shrink-0 ${l.out ? 'text-ink-950' : 'text-success'}`}>{signed(l)}</strong>
                  </span>
                  <span className="mb-1.5 mt-0.5 block text-xs text-ink-600">{formatDate(l.day)} · {l.account}{l.entries.length > 1 ? ` · ${l.entries.length} entries` : ''}</span>
                  <span className="flex flex-wrap gap-1.5"><Badge tone={STATE[l.state][0]}>{STATE[l.state][1]}</Badge>{l.reopened ? <Badge tone="danger">Entry changed</Badge> : null}{l.state === 'MISSING' && l.likely.length ? <Badge>Maybe found</Badge> : null}{l.questions ? <Badge tone="info">Question open</Badge> : null}</span>
                </button>
              )
            })}
          </Card>
          <LoadMore query={query} shown={rows.length} total={total} />
        </>
      ) : null}
      {opened ? <LineSheet line={opened} accountant={accountant} onAsk={() => { setAsking(opened); setOpened(null) }} onClose={() => setOpened(null)} /> : null}
      {asking ? <AskModal about={{ about: 'BANK_LINE', bankLineId: asking._id }} subject={`Bank line ${rupees(asking.amount)} ${asking.out ? 'out' : 'in'}, ${formatDate(asking.day)}`} onClose={() => setAsking(null)} /> : null}
    </>
  )
}

export function AccountsBank() {
  const accountant = useAccountant()
  const { month, params, set } = useScope()
  const filter = FILTERS.some(([id]) => id === params.get('filter')) ? params.get('filter') : 'open'
  const accounts = useQuery({ queryKey: ['accounts', 'bank-accounts'], queryFn: accountsApi.bankAccounts })
  return (
    <div>
      {accounts.isLoading ? <TableSkeleton rows={3} /> : null}
      {accounts.isError ? <ErrorState message={accounts.error.message} onRetry={accounts.refetch} /> : null}
      {accounts.data ? <Accounts query={accounts} accountant={accountant} /> : null}
      {accounts.data?.accounts.length ? (
        <>
          <ScopePicker withPlaces={false} />
          <FilterPills className="mb-4" value={filter} onChange={(next) => set({ filter: next })} options={FILTERS.map(([value, label]) => ({ value, label }))} />
          {filter === 'unbanked' ? <NotInBank month={month} /> : <Lines filter={filter} accounts={accounts.data.accounts} />}
        </>
      ) : null}
    </div>
  )
}
