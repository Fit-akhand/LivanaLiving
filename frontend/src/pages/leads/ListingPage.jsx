import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Copy, ExternalLink } from 'lucide-react'
import { listingApi } from '../../services/apis'
import { Badge, Button, Card, EmptyState, ErrorState, Field, Input, PageHeader, Select, TableSkeleton, Textarea } from '../../components/ui'
import { toast } from '../../store/toastStore'
import { priceRangeText } from '../../utils/pricing'

export const ROOM_LABELS = { SINGLE: 'Single', DOUBLE: 'Twin', TRIPLE: 'Triple', DORMITORY: 'Dormitory' }

const toForm = (l) => ({
  published: l.published, audience: l.audience || 'ANY', headline: l.headline || '', description: l.description || '',
  amenities: (l.amenities || []).join(', '), contactPhone: l.contactPhone || '', showFoodMenu: l.showFoodMenu !== false, mapUrl: l.mapUrl || '',
  reserveEnabled: Boolean(l.reserveEnabled), reserveAmount: l.reserveAmount || '', reserveTerms: l.reserveTerms || '',
})

function ListingCard({ item, orgSlug }) {
  const qc = useQueryClient()
  const [open, setOpen] = useState(false)
  const [form, setForm] = useState(() => toForm(item.listing))
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value })
  const save = useMutation({
    mutationFn: (published) => listingApi.save(item.property._id, { ...form, published, amenities: form.amenities.split(',').map((a) => a.trim()).filter(Boolean), reserveAmount: form.reserveAmount === '' ? null : Number(form.reserveAmount) }),
    onSuccess: (_data, published) => { setForm((f) => ({ ...f, published })); toast.success(published ? 'Saved. The page is live.' : 'Saved. The page is hidden.'); qc.invalidateQueries({ queryKey: ['listings'] }) },
    onError: (e) => toast.error(e.errors?.[0]?.message || e.message),
  })
  const live = item.listing.published && orgSlug ? `${window.location.origin}/stays/${orgSlug}/${item.listing.slug}` : null

  return (
    <Card className="p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-display text-xl text-ink-950">{item.property.name}</h2>
          <p className="text-sm text-ink-600">{item.vacancy.available} free bed{item.vacancy.available === 1 ? '' : 's'}{item.vacancy.upcoming ? ` · ${item.vacancy.upcoming} freeing soon` : ''}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={item.listing.published ? 'success' : 'neutral'}>{item.listing.published ? 'Public' : 'Hidden'}</Badge>
          {live ? (
            <>
              <Button size="sm" variant="secondary" onClick={() => navigator.clipboard.writeText(live).then(() => toast.success('Link copied.'), () => window.prompt('Copy this link', live))}><Copy size={15} /> Copy link</Button>
              <a href={live} target="_blank" rel="noreferrer"><Button size="sm" variant="secondary"><ExternalLink size={15} /> View</Button></a>
            </>
          ) : null}
          <Button size="sm" onClick={() => setOpen(!open)}>{open ? 'Close' : 'Edit'}</Button>
        </div>
      </div>
      {open ? (
        <form className="mt-5 grid gap-4 border-t border-line pt-5" onSubmit={(e) => { e.preventDefault(); save.mutate(form.published) }}>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Headline"><Input value={form.headline} onChange={set('headline')} maxLength={120} placeholder="Furnished rooms near the metro" /></Field>
            <Field label="Who can stay"><Select value={form.audience} onChange={set('audience')}><option value="ANY">Anyone</option><option value="BOYS">Boys</option><option value="GIRLS">Girls</option></Select></Field>
          </div>
          <Field label="Description"><Textarea rows={4} value={form.description} onChange={set('description')} maxLength={2000} /></Field>
          <div className="rounded-xl border border-line bg-ink-50 p-4 text-sm">
            <p className="font-semibold text-ink-950">Price and facilities shown on the page</p>
            <p className="tabular mt-1 text-ink-700">{priceRangeText(item.offer?.price)} · {item.offer?.facilities?.length ? item.offer.facilities.join(', ') : 'No facilities listed yet'}</p>
            <Link to="/prices" className="mt-1 inline-block font-semibold text-brand hover:underline">Change in Prices &amp; facilities</Link>
          </div>
          <Field label="Extra highlights (optional)" hint="Separate with commas, for example: Near the metro, Quiet study area."><Input value={form.amenities} onChange={set('amenities')} /></Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Contact number" hint="Empty uses your business number."><Input type="tel" value={form.contactPhone} onChange={set('contactPhone')} maxLength={20} /></Field>
            <Field label="Google Maps link"><Input type="url" value={form.mapUrl} onChange={set('mapUrl')} placeholder="https://maps.google.com/…" /></Field>
          </div>
          <fieldset className="grid gap-3 rounded-xl border border-line p-4">
            <legend className="px-1 text-[13px] font-semibold text-ink-800">Reserve online</legend>
            <label className="flex items-start gap-2.5 text-sm text-ink-800">
              <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--color-brand)]" checked={form.reserveEnabled} onChange={(e) => setForm({ ...form, reserveEnabled: e.target.checked })} />
              <span>Let visitors pay a token by UPI to reserve a bed<span className="block text-xs text-ink-600">Needs a UPI ID in <Link to="/payment-settings" className="text-brand underline">Payment settings</Link>. A bed is held only after you check the money under Bookings.</span></span>
            </label>
            {form.reserveEnabled ? (
              <>
                <Field label="Token amount (₹)" required><Input type="number" inputMode="numeric" min="1" step="1" value={form.reserveAmount} onChange={set('reserveAmount')} required /></Field>
                <Field label="Rules shown before payment" hint="Say when the token is returned and when it is not. If empty, visitors are told to ask you."><Textarea rows={3} maxLength={600} value={form.reserveTerms} onChange={set('reserveTerms')} /></Field>
              </>
            ) : null}
          </fieldset>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4 accent-[var(--color-brand)]" checked={form.showFoodMenu} onChange={(e) => setForm({ ...form, showFoodMenu: e.target.checked })} /> Show the food menu on the public page</label>
          <div className="flex flex-wrap justify-end gap-2">
            {item.listing.published ? <Button variant="secondary" disabled={save.isPending} onClick={() => save.mutate(false)}>Hide page</Button> : <Button type="submit" variant="secondary" disabled={save.isPending}>Save as draft</Button>}
            <Button loading={save.isPending} onClick={() => save.mutate(true)}>{item.listing.published ? 'Save' : 'Save and publish'}</Button>
          </div>
        </form>
      ) : null}
    </Card>
  )
}

export function ListingPage() {
  const query = useQuery({ queryKey: ['listings'], queryFn: listingApi.list, refetchOnWindowFocus: false })
  const orgSlug = query.data?.orgSlug
  const items = query.data?.items || []
  const all = orgSlug && items.some((i) => i.listing.published) ? `${window.location.origin}/stays/${orgSlug}` : null

  return (
    <div>
      <PageHeader
        title="Public page"
        description="A page anyone can open to see free beds and send an enquiry. Nothing is public until you publish it."
        actions={all ? <a href={all} target="_blank" rel="noreferrer"><Button variant="secondary"><ExternalLink size={16} /> All public properties</Button></a> : null}
      />
      <div className="grid gap-3">
        {query.isLoading ? <TableSkeleton rows={3} /> : null}
        {query.isError ? <ErrorState message={query.error.message} onRetry={query.refetch} /> : null}
        {items.map((item) => <ListingCard key={item.property._id} item={item} orgSlug={orgSlug} />)}
        {query.data && !items.length ? <EmptyState title="Add a property first" description="Go to Properties and add one, then come back here." /> : null}
      </div>
    </div>
  )
}
