import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supportApi } from '../../services/apis'
import { Badge, Button, Card } from '../ui'
import { ConfirmDialog } from '../modals/Modal'
import { toast } from '../../store/toastStore'
import { asArray } from '../../utils/collections'
import { formatDate, formatDateTime } from '../../utils/format'

const ACTION = { SIGN_IN: 'Signed in', VIEW_AS: 'Looked at the screens of', CHANGE: 'Changed', REFUSED: 'Was refused' }

// The owner sees who looks after the app, what they did, and can switch the access off.
export function SupportAccess() {
  const qc = useQueryClient()
  const query = useQuery({ queryKey: ['support-access'], queryFn: supportApi.access, retry: false })
  const [asking, setAsking] = useState(null)
  const save = useMutation({
    mutationFn: ({ id, enabled }) => supportApi.setAccess(id, enabled),
    onSuccess: (data) => { qc.setQueryData(['support-access'], data); setAsking(null); toast.success('Saved.') },
    onError: (e) => { toast.error(e.message); setAsking(null) },
  })
  const accounts = asArray(query.data?.accounts)
  const activity = asArray(query.data?.activity)
  if (query.isError || !accounts.length) return null

  return (
    <Card className="mt-4 grid gap-4 p-6">
      <div>
        <h2 className="text-xl font-semibold text-ink-950">Maintenance access</h2>
        <p className="text-sm text-ink-600">For whoever looks after your app. They can see your business, but cannot change money, prices, agreements or accounts, or delete anything.</p>
      </div>
      <ul className="divide-y divide-line">
        {accounts.map((a) => {
          const on = a.status === 'ACTIVE'
          return (
            <li key={a._id} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div className="min-w-0">
                <p className="flex flex-wrap items-center gap-2 font-semibold text-ink-950">{a.name} <Badge tone={on ? 'success' : 'neutral'}>{on ? 'On' : 'Off'}</Badge></p>
                <p className="break-all text-sm text-ink-600">{a.email} · {a.lastLoginAt ? `last signed in ${formatDate(a.lastLoginAt)}` : 'has not signed in'}</p>
              </div>
              <Button size="sm" variant={on ? 'danger' : 'secondary'} onClick={() => setAsking({ id: a._id, name: a.name, enabled: !on })}>{on ? 'Switch off' : 'Switch on'}</Button>
            </li>
          )
        })}
      </ul>
      <div>
        <h3 className="mb-1 text-sm font-semibold text-ink-950">What was done</h3>
        {!activity.length ? <p className="text-sm text-ink-600">Nothing yet.</p> : (
          <ul className="max-h-72 divide-y divide-line overflow-y-auto text-sm">
            {activity.map((row) => (
              <li key={row._id} className="py-2">
                <p className="break-all text-ink-800"><span className="font-semibold">{row.userName}</span> · {ACTION[row.action]} {row.detail}</p>
                <p className="text-xs text-ink-500">{formatDateTime(row.createdAt)}</p>
              </li>
            ))}
          </ul>
        )}
      </div>
      <ConfirmDialog
        open={Boolean(asking)}
        title={asking?.enabled ? 'Switch maintenance access on?' : 'Switch maintenance access off?'}
        danger={asking && !asking.enabled}
        description={asking?.enabled ? `${asking?.name} will be able to sign in again.` : `${asking?.name} is signed out at once and cannot sign in.`}
        confirmLabel={asking?.enabled ? 'Switch on' : 'Switch off'}
        loading={save.isPending}
        onClose={() => setAsking(null)}
        onConfirm={() => save.mutate(asking)}
      />
    </Card>
  )
}
