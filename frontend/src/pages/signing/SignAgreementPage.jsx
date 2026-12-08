import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, Circle } from 'lucide-react'
import { documentApi, kycApi, onboardingApi } from '../../services/apis'
import { Button, Card, ErrorState, PageHeader, Skeleton } from '../../components/ui'
import { KycUploads } from '../../components/docs/KycUploads'
import { DocumentBody } from '../../components/docs/DocumentView'
import { DocumentPaper } from '../../components/docs/DocumentPaper'
import { SignPanel } from '../../components/docs/SignPanel'
import { PapersFields, papersBody, papersForm } from '../../components/booking/BookingPapers'
import { AgreementModal } from '../kyc/KycPanel'
import { RenewModal } from '../../components/docs/RenewModal'
import { useAuthStore } from '../../store/authStore'
import { toast } from '../../store/toastStore'
import { nameOf } from '../../utils/format'

const fail = (e) => toast.error(e.errors?.[0]?.message || e.message)
// Gaps that are filled in on this screen's own form; the rest come from terms, the profile or the property.
const PERSON_KEYS = ['fatherName', 'motherName', 'permanentAddress', 'idType', 'idLast4']

const Step = ({ done, title }) => (
  <h2 className="flex items-center gap-2 font-display text-xl text-ink-950">
    {done ? <Check size={20} className="text-success" aria-label="Done" /> : <Circle size={20} className="text-ink-300" aria-label="To do" />}
    {title}
  </h2>
)

// Names and address that go into the agreement, asked here if they were not given earlier.
function Details({ tenantId, details, onDone }) {
  const [form, setForm] = useState(() => papersForm(details))
  const save = useMutation({ mutationFn: () => kycApi.save(tenantId, papersBody(form)), onSuccess: () => { toast.success('Details saved.'); onDone() }, onError: fail })
  return (
    <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); save.mutate() }}>
      <PapersFields value={form} onChange={setForm} idLast4={details?.idLast4} required />
      <div><Button type="submit" variant="secondary" loading={save.isPending}>Save details</Button></div>
    </form>
  )
}

// Everything for signing the agreement on the spot: photos, details, the resident's signature, then the
// manager's. Nothing is sent to the resident.
export function SignAgreementPage() {
  const { tenantId } = useParams()
  const qc = useQueryClient()
  const user = useAuthStore((s) => s.user)
  const [termsOpen, setTermsOpen] = useState(false)
  const [editDetails, setEditDetails] = useState(false)
  const [renewOpen, setRenewOpen] = useState(false)
  const onboarding = useQuery({ queryKey: ['onboarding', tenantId], queryFn: () => onboardingApi.get(tenantId) })
  const kyc = useQuery({ queryKey: ['kyc', tenantId], queryFn: () => kycApi.get(tenantId), refetchOnWindowFocus: false })
  const agreementId = onboarding.data?.agreement?._id
  const doc = useQuery({ queryKey: ['document', agreementId], queryFn: () => documentApi.get(agreementId), enabled: Boolean(agreementId), refetchOnWindowFocus: false })
  const preview = useQuery({ queryKey: ['agreement-preview', tenantId, kyc.dataUpdatedAt], queryFn: () => kycApi.previewAgreement(tenantId), enabled: Boolean(kyc.data) && onboarding.data && !agreementId })
  const refresh = () => ['onboarding', 'kyc', 'document', 'documents', 'tenant', 'incomplete'].forEach((key) => qc.invalidateQueries({ queryKey: [key] }))

  const create = useMutation({ mutationFn: () => kycApi.createAgreement(tenantId, preview.data.terms), onSuccess: () => { toast.success('Agreement is ready for signing.'); refresh() }, onError: fail })
  const resident = useMutation({ mutationFn: (signed) => documentApi.signInPerson(agreementId, signed), onSuccess: () => { toast.success('Resident signature saved.'); refresh() }, onError: fail })
  const manager = useMutation({ mutationFn: (signed) => documentApi.countersign(agreementId, signed), onSuccess: () => { toast.success('Signed by both. Saved on the tenant profile.'); refresh() }, onError: fail })

  if (onboarding.isLoading || kyc.isLoading) return <Skeleton className="h-96 w-full" />
  if (onboarding.isError) return <ErrorState message={onboarding.error.message} onRetry={onboarding.refetch} />
  if (kyc.isError) return <ErrorState message={kyc.error.message} onRetry={kyc.refetch} />
  const { tenant, can } = onboarding.data
  const kinds = new Set(kyc.data.documents.map((d) => d.kind))
  const photosDone = kinds.has('PHOTO') && kinds.has('ID_FRONT')
  const gaps = preview.data?.gaps || []
  const personGaps = gaps.filter((g) => PERSON_KEYS.includes(g.key))
  const otherGaps = gaps.filter((g) => !PERSON_KEYS.includes(g.key))
  const agreement = agreementId ? doc.data : null
  const status = onboarding.data.agreement?.status
  const residentSigned = ['TENANT_SIGNED', 'COMPLETED'].includes(status)
  const complete = status === 'COMPLETED'
  const isManagement = ['BUSINESS_OWNER', 'PROPERTY_MANAGER'].includes(user?.role)
  const photo = kyc.data.documents.find((d) => d.kind === 'PHOTO')

  if (!can.manageDocs) return <Card className="p-6 text-sm text-ink-700">You are not allowed to prepare agreements. Ask a manager.</Card>

  return (
    <div className="mx-auto grid max-w-3xl gap-5">
      <PageHeader
        title={`Agreement: ${tenant.name}`}
        description={`${nameOf(tenant.property)} · sign here, on this phone`}
        actions={<Link to={`/tenants/${tenantId}/onboarding`}><Button variant="secondary">{complete ? 'Move-in checklist' : 'Do this later'}</Button></Link>}
      />

      {complete ? (
        <Card className="flex flex-wrap items-center justify-between gap-3 border-brand p-5">
          <p className="text-ink-900"><strong>Signed by both.</strong> The agreement is saved on {tenant.name}’s profile.</p>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={() => setRenewOpen(true)}>Renew agreement</Button>
            <Link to={`/tenants/${tenantId}?tab=kyc`}><Button>Open tenant profile</Button></Link>
          </div>
        </Card>
      ) : null}

      {!residentSigned ? (
        <Card className="grid gap-4 p-5">
          <Step done={photosDone} title="1. Photo and ID" />
          <KycUploads
            kinds={['PHOTO', 'ID_FRONT', 'ID_BACK']}
            documents={kyc.data.documents}
            fileUrl={(docId) => kycApi.fileUrl(tenantId, docId)}
            editable
            staff
            onUpload={async (kind, file) => { await kycApi.upload(tenantId, kind, file); refresh() }}
            onRemove={async (docId) => { await kycApi.remove(tenantId, docId); refresh() }}
          />
        </Card>
      ) : null}

      {!agreementId ? (
        <>
          <Card className="grid gap-4 p-5">
            <Step done={Boolean(preview.data) && !personGaps.length} title="2. Licence details" />
            {!preview.data ? <Skeleton className="h-10 w-full" /> : personGaps.length || editDetails
              ? <><p className="text-sm text-ink-600">{personGaps.length ? `Needed for the agreement: ${personGaps.map((g) => g.label).join(', ')}.` : 'Change what is wrong, then save.'}</p><Details key={kyc.dataUpdatedAt} tenantId={tenantId} details={kyc.data.details} onDone={() => { setEditDetails(false); refresh() }} /></>
              : <div className="flex flex-wrap items-center justify-between gap-3 text-sm"><p className="text-ink-700">Father: <strong>{kyc.data.details.fatherName}</strong> · Mother: <strong>{kyc.data.details.motherName}</strong><br />{kyc.data.details.permanentAddress}</p><Button size="sm" variant="secondary" onClick={() => setEditDetails(true)}>Change</Button></div>}
          </Card>
          <Card className="grid gap-4 p-5">
            <Step title="3. Check the agreement" />
            {preview.isError ? <p className="text-sm text-danger">{preview.error.message}</p> : null}
            {preview.data ? <div className="max-h-96 overflow-y-auto rounded-xl border border-line p-4"><DocumentBody body={preview.data.body} /></div> : <Skeleton className="h-40 w-full" />}
            {otherGaps.length ? (
              <div className="rounded-xl border border-warning/40 p-3 text-sm text-warning" role="alert">
                <p className="font-semibold">Still missing: {otherGaps.map((g) => g.label).join(', ')}.</p>
                <p className="mt-1">Rent, dates and room: use “Change rent, dates or terms”. A resident’s name or gender: <Link className="underline" to={`/tenants/${tenantId}/edit`}>edit the tenant</Link>. Business details: <Link className="underline" to="/organization">your organization page</Link>.</p>
              </div>
            ) : null}
            <div className="flex flex-wrap gap-2">
              <Button disabled={!preview.data || Boolean(gaps.length)} loading={create.isPending} onClick={() => create.mutate()}>Agreement is correct, go to signing</Button>
              <Button variant="secondary" onClick={() => setTermsOpen(true)}>Change rent, dates or terms</Button>
            </div>
          </Card>
        </>
      ) : null}

      {agreementId && doc.isError ? <ErrorState message={doc.error.message} onRetry={doc.refetch} /> : null}
      {agreement ? <DocumentPaper doc={agreement} photoUrl={photo ? kycApi.fileUrl(tenantId, photo._id) : null} /> : null}

      {status === 'SENT' ? (
        <SignPanel
          title={`Resident signs: ${tenant.name}`}
          buttonLabel="Save resident’s signature"
          defaultName={tenant.name}
          loading={resident.isPending}
          disabled={!photosDone}
          disabledReason="Take the resident’s photo and ID card (front) first."
          onSign={(signed) => resident.mutate(signed)}
        />
      ) : null}
      {status === 'TENANT_SIGNED' && isManagement ? (
        <SignPanel title="Manager signs" buttonLabel="Sign as manager" defaultName={user?.name || ''} loading={manager.isPending} onSign={(signed) => manager.mutate(signed)} />
      ) : null}
      {status === 'TENANT_SIGNED' && !isManagement ? (
        <Card className="p-5 text-sm text-ink-700">The resident has signed. Now the manager opens <strong>{tenant.name} → Move-in checklist → Countersign</strong> on their own phone and signs.</Card>
      ) : null}

      <RenewModal open={renewOpen} tenantId={tenantId} tenantName={tenant.name} initialMonths={tenant.extensionRequest?.status === 'WAITING' ? tenant.extensionRequest.months : undefined} onClose={() => setRenewOpen(false)} />
      <AgreementModal open={termsOpen} onClose={() => setTermsOpen(false)} tenantId={tenantId} onDone={refresh} />
    </div>
  )
}
