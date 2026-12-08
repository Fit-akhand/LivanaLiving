// A resident's wish to stay longer, as the management sees it: renew (months filled in) or say no.
import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { kycApi } from '../../services/apis'
import { Button, Field, Textarea } from '../ui'
import { Modal } from '../modals/Modal'
import { RenewModal } from './RenewModal'
import { toast } from '../../store/toastStore'
import { useAuthStore } from '../../store/authStore'
import { can } from '../../config/authz'
import { PERMISSIONS } from '../../config/permissions'
import { formatDate } from '../../utils/format'

export function ExtensionRequest({ tenantId, tenantName, months, note, askedAt, onDone }) {
  const user = useAuthStore((s) => s.user)
  const qc = useQueryClient()
  const [renewing, setRenewing] = useState(false)
  const [declining, setDeclining] = useState(false)
  const [reason, setReason] = useState('')
  const refresh = () => {
    ;['agreements-ending', 'tenant', 'onboarding'].forEach((key) => qc.invalidateQueries({ queryKey: [key] }))
    onDone?.()
  }
  const decline = useMutation({
    mutationFn: () => kycApi.declineExtension(tenantId, reason.trim()),
    onSuccess: () => { toast.success('The resident has been told.'); setDeclining(false); refresh() },
    onError: (e) => toast.error(e.errors?.[0]?.message || e.message),
  })
  const may = can(user, PERMISSIONS.EDIT_TENANTS) || can(user, PERMISSIONS.MANAGE_DOCUMENTS)

  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="min-w-0 text-sm">
        <p className="font-semibold text-ink-950">Asks to extend by {months} month{months === 1 ? '' : 's'}</p>
        <p className="text-ink-600">Asked on {formatDate(askedAt)}{note ? ` · “${note}”` : ''}</p>
      </div>
      {may ? (
        <div className="flex gap-2">
          <Button size="sm" onClick={() => setRenewing(true)}>Renew</Button>
          <Button size="sm" variant="secondary" onClick={() => setDeclining(true)}>Say no</Button>
        </div>
      ) : null}
      <RenewModal open={renewing} tenantId={tenantId} tenantName={tenantName} initialMonths={months} onClose={() => setRenewing(false)} onDone={refresh} />
      <Modal open={declining} title="Say no to the extension" onClose={() => setDeclining(false)} footer={<><Button variant="secondary" onClick={() => setDeclining(false)}>Cancel</Button><Button variant="danger" disabled={reason.trim().length < 3} loading={decline.isPending} onClick={() => decline.mutate()}>Send answer</Button></>}>
        <Field label="Reason, shown to the resident" required><Textarea rows={3} maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
      </Modal>
    </div>
  )
}
