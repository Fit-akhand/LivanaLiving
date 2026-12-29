// The admin's own page: one switch for the whole app and two smaller ones.
import { useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { CalendarPlus, CreditCard, Eye, LogOut, PauseCircle, Power } from 'lucide-react'
import { adminApi } from '../../services/apis'
import { queryClient } from '../../app/queryClient'
import { BRAND } from '../../config/brand'
import { Badge, Button, Card, ErrorState, Field, TableSkeleton, Textarea } from '../../components/ui'
import { ThemeToggle } from '../../components/ui/ThemeToggle'
import { Modal } from '../../components/modals/Modal'
import { useAuthStore } from '../../store/authStore'
import { toast } from '../../store/toastStore'
import { formatDateTime } from '../../utils/format'

const MODES = {
  ON: { label: 'On', text: 'Everything works.', Icon: Power, tone: 'success' },
  VIEW: { label: 'View only', text: 'Everyone sees everything, nobody can change anything.', Icon: Eye, tone: 'warning' },
  PAUSED: { label: 'Paused', text: 'Only you can enter. Everyone else sees “The service is paused”.', Icon: PauseCircle, tone: 'danger' },
}
const SWITCHES = {
  bookings: { label: 'New bookings', off: 'Nobody can make a new booking, and the public page takes no reservations.', Icon: CalendarPlus },
  onlinePayments: { label: 'Online payments', off: 'Residents cannot start an online payment. UPI and cash go on.', Icon: CreditCard },
}
const said = (what, value) => (what === 'mode' ? MODES[value]?.label || 'On' : value ? 'on' : 'off')

function AskReason({ change, saving, onSave, onClose }) {
  const [reason, setReason] = useState('')
  const mode = change.what === 'mode' ? MODES[change.to] : null
  return (
    <Modal open onClose={onClose} title={mode ? (change.to === 'PAUSED' ? 'Pause the whole app?' : 'Set to view only?') : `Switch off ${SWITCHES[change.what].label.toLowerCase()}?`}
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button variant={change.to === 'PAUSED' ? 'danger' : 'primary'} loading={saving} disabled={reason.trim().length < 2} onClick={() => onSave({ ...change, reason: reason.trim() })}>{mode ? (change.to === 'PAUSED' ? 'Pause' : 'Set to view only') : 'Switch off'}</Button></>}>
      <p className="mb-4 text-sm text-ink-600">{mode ? mode.text : SWITCHES[change.what].off} Nothing is deleted, and one click starts it again.{mode ? ' Daily reminders and bills wait until then.' : ''}</p>
      <Field label="Reason" required hint="Only you see it, in the history."><Textarea rows={3} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
    </Modal>
  )
}

export function AdminPage() {
  const user = useAuthStore((s) => s.user)
  const logout = useAuthStore((s) => s.logout)
  const [asking, setAsking] = useState(null)
  const query = useQuery({ queryKey: ['admin-control'], queryFn: adminApi.control })
  const save = useMutation({
    mutationFn: adminApi.change,
    onSuccess: (data, { what, to }) => {
      queryClient.setQueryData(['admin-control'], data)
      queryClient.invalidateQueries({ queryKey: ['app-status'] })
      toast.success(what === 'mode' ? `The app is now: ${said(what, to)}.` : `${SWITCHES[what].label}: ${said(what, to)}.`)
      setAsking(null)
    },
    onError: (e) => { toast.error(e.message); setAsking(null); query.refetch() },
  })
  const change = (what, to) => (to === 'ON' || to === true ? save.mutate({ what, to }) : setAsking({ what, to }))
  const d = query.data
  return (
    <main className="mx-auto max-w-3xl px-4 pb-16 pt-4 sm:px-6 sm:pt-8">
      <header className="mb-6 flex items-center justify-between gap-3">
        <div className="min-w-0"><p className="text-sm text-ink-600">{BRAND.name}</p><h1 className="font-display text-3xl text-ink-950">Admin</h1></div>
        <div className="flex items-center gap-2"><ThemeToggle /><Button variant="secondary" onClick={logout}><LogOut size={16} aria-hidden="true" />Sign out</Button></div>
      </header>
      {query.isLoading ? <TableSkeleton rows={5} /> : null}
      {query.isError ? <ErrorState message={query.error.message} onRetry={query.refetch} /> : null}
      {d ? (
        <div className="grid gap-5">
          <Card className="p-5">
            <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-display text-xl text-ink-950">The whole app</h2><Badge tone={MODES[d.mode].tone}>{MODES[d.mode].label}</Badge></div>
            <div role="group" aria-label="The whole app" className="mt-4 grid gap-3 sm:grid-cols-3">
              {Object.entries(MODES).map(([mode, { label, text, Icon }]) => (
                <button key={mode} type="button" aria-pressed={d.mode === mode} disabled={save.isPending || d.mode === mode} onClick={() => change('mode', mode)}
                  className={`flex items-start gap-3 rounded-2xl border p-4 text-left sm:flex-col ${d.mode === mode ? 'border-brand bg-brand-soft ring-1 ring-brand' : 'border-line bg-card hover:border-brand'}`}>
                  <Icon size={22} className="shrink-0 text-brand" aria-hidden="true" />
                  <span><span className="block font-semibold text-ink-950">{label}</span><span className="mt-0.5 block text-sm text-ink-600">{text}</span></span>
                </button>
              ))}
            </div>
          </Card>
          <Card className="divide-y divide-line px-5 py-1">
            {Object.entries(SWITCHES).filter(([key]) => key !== 'onlinePayments' || d.gateway || !d.onlinePayments).map(([key, { label, off, Icon }]) => (
              <div key={key} className="flex items-center justify-between gap-4 py-4">
                <div className="flex min-w-0 items-start gap-3"><Icon size={20} className="mt-0.5 shrink-0 text-brand" aria-hidden="true" /><div><p className="font-semibold text-ink-950">{label}</p><p className="text-sm text-ink-600">{d[key] ? 'On' : off}</p></div></div>
                <button type="button" role="switch" aria-checked={d[key]} aria-label={label} disabled={save.isPending} onClick={() => change(key, !d[key])} className="grid h-11 w-14 shrink-0 place-items-center"><span className={`flex h-7 w-12 items-center rounded-full p-0.5 transition ${d[key] ? 'justify-end bg-brand' : 'justify-start bg-ink-400'}`}><span className="h-6 w-6 rounded-full bg-white shadow" /></span></button>
              </div>
            ))}
          </Card>
          <Card className="p-5">
            <h2 className="font-display text-xl text-ink-950">History</h2>
            {d.history.length ? <ul className="mt-1 divide-y divide-line">{d.history.map((h, i) => (
              <li key={i} className="py-3 text-sm"><p className="font-medium text-ink-950">{h.what === 'mode' ? 'The whole app' : SWITCHES[h.what].label}: {said(h.what, h.from)} → {said(h.what, h.to)}</p>{h.reason ? <p className="break-words text-ink-600">{h.reason}</p> : null}<p className="text-xs text-ink-600">{h.byName} · {formatDateTime(h.at)}</p></li>
            ))}</ul> : <p className="mt-1 text-sm text-ink-600">Nothing was changed yet.</p>}
          </Card>
          <p className="text-xs text-ink-600">Signed in as {user?.name}. The app never pauses by itself. Agree in writing with the owner what is paused, and after how many days’ notice.</p>
        </div>
      ) : null}
      {asking ? <AskReason change={asking} saving={save.isPending} onSave={save.mutate} onClose={() => setAsking(null)} /> : null}
    </main>
  )
}
