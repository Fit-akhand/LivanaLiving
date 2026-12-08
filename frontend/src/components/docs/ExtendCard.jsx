// A resident asks to stay longer. The management answers: nothing changes until a new agreement is signed.
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { residentApi } from '../../services/apis'
import { Button, Card, Field, Input, Textarea } from '../ui'
import { toast } from '../../store/toastStore'
import { formatDate } from '../../utils/format'

const months = (n) => `${n} month${n === 1 ? '' : 's'}`

export function ExtendCard({ className = '' }) {
  const qc = useQueryClient()
  const query = useQuery({ queryKey: ['my-extension'], queryFn: residentApi.extension, refetchOnMount: 'always' })
  const [text, setText] = useState('')
  const [note, setNote] = useState('')
  const count = Number(text)
  const valid = Number.isInteger(count) && count >= 1 && count <= 60
  const done = (data) => qc.setQueryData(['my-extension'], data)
  const fail = (e) => { toast.error(e.errors?.[0]?.message || e.message); query.refetch() }
  const ask = useMutation({
    mutationFn: () => residentApi.askExtension({ months: count, ...(note.trim() ? { note: note.trim() } : {}) }),
    onSuccess: (data) => { done(data); setText(''); setNote(''); toast.success('Your request has been sent.') },
    onError: fail,
  })
  const takeBack = useMutation({ mutationFn: residentApi.withdrawExtension, onSuccess: (data) => { done(data); toast.success('Request taken back.') }, onError: fail })

  const data = query.data
  // Nothing to extend until a first agreement is signed.
  if (!data?.signed) return null
  const { request, canAsk, toSign, why, endDate } = data
  const waiting = request?.status === 'WAITING'

  return (
    <Card className={`p-6 ${className}`}>
      <h2 className="font-display text-xl text-ink-950">Extend your agreement</h2>
      {endDate ? <p className="mt-1 text-sm text-ink-600">Your agreement {endDate < new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date()) ? 'ended' : 'ends'} on <strong className="text-ink-950">{formatDate(endDate)}</strong>.</p> : null}

      {waiting ? (
        <>
          <p className="mt-3 text-sm text-ink-900">You asked for <strong>{months(request.months)}</strong> more on {formatDate(request.askedAt)}. Waiting for the management to answer.</p>
          {why ? <p className="mt-2 text-sm text-warning">{why}</p> : null}
          <Button className="mt-4" variant="secondary" loading={takeBack.isPending} onClick={() => takeBack.mutate()}>Take back request</Button>
        </>
      ) : null}

      {!waiting && toSign ? (
        <div className="mt-3 grid justify-items-start gap-3">
          <p className="text-sm text-ink-900">{request?.status === 'ACCEPTED' ? `Accepted for ${months(request.agreedMonths)}${request.agreedMonths !== request.months ? ` (you asked for ${months(request.months)})` : ''}. ` : ''}Your new agreement is waiting for signatures.</p>
          <Link to="/tenant/documents"><Button>Open documents</Button></Link>
        </div>
      ) : null}

      {request?.status === 'DECLINED' ? <p className="mt-3 text-sm text-danger" role="alert">Your request for {months(request.months)} was not accepted: {request.reason}</p> : null}
      {!waiting && !toSign && why ? <p className="mt-3 text-sm text-ink-600">{why}</p> : null}

      {canAsk ? (
        <form className="mt-4 grid max-w-md gap-4" onSubmit={(e) => { e.preventDefault(); if (valid) ask.mutate(); else toast.error('Enter a number of months from 1 to 60.') }}>
          <Field label="How many months do you want to extend your agreement?" required>
            <Input type="number" min="1" max="60" step="1" inputMode="numeric" value={text} onChange={(e) => setText(e.target.value)} placeholder="For example: 6" />
          </Field>
          <Field label="Message (optional)"><Textarea rows={2} maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
          <div><Button type="submit" loading={ask.isPending} disabled={!text}>Send request</Button></div>
        </form>
      ) : null}
    </Card>
  )
}
