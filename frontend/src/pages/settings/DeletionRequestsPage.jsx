import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { accountDeletionApi } from '../../services/apis'
import { Badge, Button, Card, EmptyState, ErrorState, Field, PageHeader, TableSkeleton, Textarea } from '../../components/ui'
import { Modal } from '../../components/modals/Modal'
import { toast } from '../../store/toastStore'
import { formatDate } from '../../utils/format'

const STATES = { WAITING: ['Waiting', 'warning'], APPROVED: ['Deleted', 'success'], DECLINED: ['Declined', 'danger'], WITHDRAWN: ['Taken back', 'neutral'] }

function AnswerModal({ mode, request, onClose }) {
  const qc = useQueryClient()
  const [papers, setPapers] = useState(false)
  const [reason, setReason] = useState('')
  const approve = mode === 'approve'
  const save = useMutation({
    mutationFn: () => (approve ? accountDeletionApi.approve(request._id, { removeIdPapers: papers }) : accountDeletionApi.decline(request._id, { reason: reason.trim() })),
    onSuccess: () => { toast.success(approve ? 'Account deleted.' : 'Declined. The resident has been told.'); onClose() },
    onError: (e) => toast.error(e.errors?.[0]?.message || e.message),
    onSettled: () => ['account-deletions', 'tenants', 'tenant'].forEach((key) => qc.invalidateQueries({ queryKey: [key] })),
  })
  return (
    <Modal open title={approve ? `Delete the account of ${request.name}?` : `Decline ${request.name}?`} onClose={onClose} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" form="answer-deletion" variant={approve ? 'danger' : 'primary'} loading={save.isPending}>{approve ? 'Delete account' : 'Decline'}</Button></>}>
      <form id="answer-deletion" className="grid gap-4 text-sm text-ink-700" onSubmit={(e) => { e.preventDefault(); save.mutate() }}>
        {approve ? (
          <>
            <p>This removes the sign-in, phone number, e-mail, password and picture. It cannot be undone.</p>
            <p>The name, rent, receipts and signed agreements stay, because they are the accounts.</p>
            {request.idPapers ? (
              <label className="flex min-h-11 items-center gap-3 rounded-xl border border-line px-4 py-3 font-medium text-ink-950">
                <input type="checkbox" className="h-5 w-5 shrink-0 accent-[var(--color-brand)]" checked={papers} onChange={(e) => setPapers(e.target.checked)} />
                Also delete the ID papers ({request.idPapers})
              </label>
            ) : null}
          </>
        ) : <Field label="Reason (the resident sees this)" required><Textarea rows={3} minLength={3} maxLength={300} required value={reason} onChange={(e) => setReason(e.target.value)} /></Field>}
      </form>
    </Modal>
  )
}

// Residents who asked to have their account deleted. Only the owner answers.
export function DeletionRequestsPage() {
  const [answer, setAnswer] = useState(null)
  const query = useQuery({ queryKey: ['account-deletions'], queryFn: accountDeletionApi.list })
  const rows = Array.isArray(query.data) ? query.data : []
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="Deletion requests" description="Residents who asked to have their account deleted." />
      {query.isLoading ? <TableSkeleton rows={3} /> : null}
      {query.isError ? <ErrorState message={query.error.message} onRetry={() => query.refetch()} /> : null}
      {query.isSuccess && !rows.length ? <EmptyState title="No requests" description="A resident can ask in their app, in Profile. You will get a notification." /> : null}
      <div className="grid gap-3">
        {rows.map((r) => {
          const [label, tone] = STATES[r.status]
          return (
            <Card key={r._id} className="p-4 text-sm sm:p-5">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="break-words text-base font-semibold text-ink-950">{r.name}</p>
                  <p className="text-ink-600">{[r.property?.name, `asked ${formatDate(r.askedAt)}`].filter(Boolean).join(' · ')}</p>
                </div>
                <Badge tone={tone}>{label}</Badge>
              </div>
              {r.note ? <p className="mt-2 break-words text-ink-800">{r.note}</p> : null}
              {r.status === 'WAITING' ? (
                <>
                  <p className="mt-2 text-ink-600">{r.movedOut ? `Moved out${r.movedOutOn ? ` on ${formatDate(r.movedOutOn)}` : ''}.` : 'Still lives here. You can approve after they have moved out.'}</p>
                  <div className="mt-3 flex justify-end gap-2">
                    <Button variant="secondary" className="min-h-11" onClick={() => setAnswer({ mode: 'decline', request: r })}>Decline</Button>
                    <Button variant="danger" className="min-h-11" disabled={!r.movedOut} onClick={() => setAnswer({ mode: 'approve', request: r })}>Delete account</Button>
                  </div>
                </>
              ) : r.decidedAt ? <p className="mt-2 text-ink-600">{formatDate(r.decidedAt)}{r.decidedByName ? ` by ${r.decidedByName}` : ''}{r.reason ? ` · ${r.reason}` : ''}{r.idPapersRemoved ? ' · ID papers deleted' : ''}</p> : null}
            </Card>
          )
        })}
      </div>
      {answer ? <AnswerModal {...answer} onClose={() => setAnswer(null)} /> : null}
    </div>
  )
}
