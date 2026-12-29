import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { residentApi } from '../../services/apis'
import { Badge, Button, Card, Field, Skeleton, Textarea } from '../ui'
import { Modal } from '../modals/Modal'
import { toast } from '../../store/toastStore'
import { formatDate } from '../../utils/format'

const fail = (e) => toast.error(e.errors?.[0]?.message || e.message)

// A resident asks to have their account deleted, and can take it back until the owner answers.
export function DeleteAccountCard() {
  const qc = useQueryClient()
  const [open, setOpen] = useState(false)
  const [note, setNote] = useState('')
  const query = useQuery({ queryKey: ['my-deletion'], queryFn: residentApi.accountDeletion })
  const refresh = () => qc.invalidateQueries({ queryKey: ['my-deletion'] })
  const ask = useMutation({
    mutationFn: () => residentApi.askAccountDeletion(note.trim() ? { note: note.trim() } : {}),
    onSuccess: () => { toast.success('Your request has been sent to the owner.'); setOpen(false); setNote(''); refresh() },
    onError: fail,
  })
  const back = useMutation({ mutationFn: residentApi.withdrawAccountDeletion, onSuccess: () => { toast.success('Request taken back.'); refresh() }, onError: (e) => { fail(e); refresh() } })

  if (query.isLoading) return <Skeleton className="mt-5 h-32 w-full" />
  if (query.isError) return <Card className="mt-5 flex items-center justify-between gap-3 p-5 text-sm"><span className="text-danger">{query.error.message}</span><Button variant="secondary" onClick={() => query.refetch()}>Retry</Button></Card>
  const { request, movedOut } = query.data
  const waiting = request?.status === 'WAITING'
  return (
    <Card className="mt-5 p-6">
      <div className="flex items-start justify-between gap-3">
        <h2 className="font-display text-xl text-ink-950">Delete my account</h2>
        {waiting ? <Badge tone="warning">Waiting</Badge> : request?.status === 'DECLINED' ? <Badge tone="danger">Declined</Badge> : null}
      </div>
      {waiting ? (
        <p className="mt-2 text-sm text-ink-600">Asked on {formatDate(request.askedAt)}. {movedOut ? 'The owner will answer.' : 'The owner can approve it after you have moved out.'}</p>
      ) : (
        <>
          {request?.status === 'DECLINED' ? <p className="mt-2 text-sm text-ink-800">Declined on {formatDate(request.decidedAt)}: {request.reason}</p> : null}
          <p className="mt-2 text-sm text-ink-600">Ask the owner to remove your sign-in, phone number, e-mail and picture. Your name, receipts and signed agreements stay in the accounts. <Link to="/privacy" className="text-brand hover:underline">Read more</Link></p>
        </>
      )}
      <Button variant="secondary" className="mt-4 min-h-11" loading={back.isPending} onClick={() => (waiting ? back.mutate() : setOpen(true))}>{waiting ? 'Take it back' : 'Ask to delete'}</Button>
      <Modal open={open} title="Delete my account?" onClose={() => setOpen(false)} footer={<><Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button><Button variant="danger" loading={ask.isPending} onClick={() => ask.mutate()}>Send request</Button></>}>
        <p className="mb-4 text-sm text-ink-700">After the owner approves, you cannot sign in again and this cannot be undone. Save your receipts first.{movedOut ? '' : ' It can be approved only after you have moved out.'}</p>
        <Field label="Note (optional)"><Textarea rows={3} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      </Modal>
    </Card>
  )
}
