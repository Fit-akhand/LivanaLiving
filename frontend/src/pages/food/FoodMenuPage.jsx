import { useEffect, useState } from 'react'
import { Eye, MoreHorizontal, Pencil, Printer, Sparkles } from 'lucide-react'
import { Modal } from '../../components/modals/Modal'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { foodMenuApi, propertyApi } from '../../services/apis'
import { Button, Card, EmptyState, ErrorState, Field, PageHeader, Select, TableSkeleton } from '../../components/ui'
import { MealCount } from './MealCount'
import { MenuPoster } from '../../components/food/MenuPoster'
import { printArea } from '../../utils/print'
import { usePropertyStore } from '../../store/propertyStore'
import { useAuthStore } from '../../store/authStore'
import { can } from '../../config/authz'
import { PERMISSIONS } from '../../config/permissions'
import { toast } from '../../store/toastStore'
import { formatDateTime } from '../../utils/format'
import { asArray } from '../../utils/collections'
import { DAYS, MEALS, toGrid, fromGrid } from '../../utils/menu'
import { SAMPLE_MENU_NOTE, STANDARD_MENU } from '../../utils/standardMenu'

export function FoodMenuPage() {
  const qc = useQueryClient()
  const user = useAuthStore((s) => s.user)
  const currentPropertyId = usePropertyStore((s) => s.currentPropertyId)
  const properties = useQuery({ queryKey: ['properties'], queryFn: propertyApi.list, retry: false })
  const list = asArray(properties.data)
  const [chosen, setChosen] = useState('')
  const [actionsOpen, setActionsOpen] = useState(false)
  const propertyId = chosen || currentPropertyId || list[0]?._id || ''
  const query = useQuery({ queryKey: ['food-menu', propertyId], queryFn: () => foodMenuApi.get(propertyId), enabled: Boolean(propertyId), refetchOnWindowFocus: false })
  const [form, setForm] = useState(null)
  const [notify, setNotify] = useState(false)
  const [editing, setEditing] = useState(true)
  // Which row to mark: today's day in India.
  const todayKey = new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone: 'Asia/Kolkata' }).format(new Date()).slice(0, 3).toUpperCase()
  const editable = can(user, PERMISSIONS.MANAGE_FOOD_MENU)

  useEffect(() => {
    const m = query.data
    setForm(m ? { meals: m.meals?.length ? m.meals : MEALS.map((x) => x.id), timings: { ...(m.timings || {}) }, grid: toGrid(m.entries), note: m.note || '' } : null)
  }, [query.data])

  const save = useMutation({
    mutationFn: () => foodMenuApi.save(propertyId, {
      meals: form.meals,
      timings: Object.fromEntries(MEALS.map((m) => [m.id, form.timings[m.id] || ''])),
      entries: fromGrid(form.grid),
      note: form.note,
      notifyTenants: notify,
    }),
    onSuccess: () => { toast.success('Food menu saved.'); setNotify(false); qc.invalidateQueries({ queryKey: ['food-menu', propertyId] }) },
    onError: (e) => toast.error(e.errors?.[0]?.message || e.message),
  })

  const toggleMeal = (id) => setForm((f) => ({ ...f, meals: MEALS.map((m) => m.id).filter((m) => (m === id ? !f.meals.includes(m) : f.meals.includes(m))) }))
  const setCell = (day, meal, value) => setForm((f) => ({ ...f, grid: { ...f.grid, [`${day}:${meal}`]: value } }))
  // Fills the form only; nothing changes for residents until it is saved.
  const useStandard = () => {
    if (Object.values(form.grid).some((v) => v.trim()) && !window.confirm('Replace what is on screen with the sample weekly menu?')) return
    setForm((f) => ({ ...f, meals: STANDARD_MENU.meals, grid: toGrid(STANDARD_MENU.entries), note: SAMPLE_MENU_NOTE }))
    toast.success('Sample menu filled in. Change it to the real menu, clear the note, then press “Save menu”.')
  }

  if (properties.data && !list.length) return <EmptyState title="Add a property first" description="Go to Properties and add one, then set its food menu." />

  return (
    <div>
      <PageHeader
        title="Food menu"
        description="A weekly menu for each property. Residents see it in their app."
        actions={
          <>
            {/* Mobile: compact 1 row */}
            <div className="flex w-full items-center gap-2 sm:hidden">
              {editable ? (
                <>
                  <Button size="sm" variant="secondary" className="flex-1" disabled={!form} onClick={() => setEditing((v) => !v)}>
                    {editing ? <><Eye size={15} /> Preview</> : <><Pencil size={15} /> Edit</>}
                  </Button>
                  <Button size="sm" className="flex-1" loading={save.isPending} disabled={!form || !form.meals.length} onClick={() => save.mutate()}>
                    Save menu
                  </Button>
                </>
              ) : (
                <Button size="sm" variant="secondary" className="flex-1" disabled={!form} onClick={() => { setEditing(false); setTimeout(printArea, 100) }}>
                  <Printer size={15} /> Print or save
                </Button>
              )}
              <Button size="sm" variant="secondary" onClick={() => setActionsOpen(true)} aria-label="More menu actions">
                <MoreHorizontal size={16} />
              </Button>
            </div>
            {/* Desktop / Tablet */}
            <div className="hidden flex-wrap items-center gap-2 sm:flex">
              <Button variant="secondary" disabled={!form} onClick={() => { setEditing(false); setTimeout(printArea, 100) }}><Printer size={16} /> Print or save</Button>
              {editable ? (
                <>
                  <Button variant="secondary" disabled={!form} onClick={useStandard}>Fill a sample menu</Button>
                  <Button variant="secondary" disabled={!form} onClick={() => setEditing((v) => !v)}>{editing ? <><Eye size={16} /> Preview</> : <><Pencil size={16} /> Edit text</>}</Button>
                  <Button loading={save.isPending} disabled={!form || !form.meals.length} onClick={() => save.mutate()}>Save menu</Button>
                </>
              ) : null}
            </div>
          </>
        }
      />
      <Modal open={actionsOpen} title="Food menu actions" onClose={() => setActionsOpen(false)}>
        <div className="grid gap-2.5">
          <button
            type="button"
            disabled={!form}
            onClick={() => { setActionsOpen(false); setEditing(false); setTimeout(printArea, 100) }}
            className="pressable flex items-center gap-3 rounded-2xl border border-line bg-paper/50 p-3.5 text-left hover:border-brand/40 disabled:opacity-50"
          >
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-brand-soft text-brand"><Printer size={18} /></span>
            <span>
              <span className="block text-sm font-semibold text-ink-950">Print or save PDF</span>
              <span className="block text-xs text-ink-600">Download or print the weekly menu poster</span>
            </span>
          </button>
          {editable ? (
            <button
              type="button"
              disabled={!form}
              onClick={() => { setActionsOpen(false); useStandard() }}
              className="pressable flex items-center gap-3 rounded-2xl border border-line bg-paper/50 p-3.5 text-left hover:border-brand/40 disabled:opacity-50"
            >
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-amber-500/10 text-amber-600 dark:text-amber-400"><Sparkles size={18} /></span>
              <span>
                <span className="block text-sm font-semibold text-ink-950">Fill a sample menu</span>
                <span className="block text-xs text-ink-600">Pre-fill a standard weekly menu to customize</span>
              </span>
            </button>
          ) : null}
        </div>
      </Modal>
      <MealCount propertyId={propertyId} />
      <Card className="grid gap-4 p-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Property">
            <Select value={propertyId} onChange={(e) => setChosen(e.target.value)}>
              {list.map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}
            </Select>
          </Field>
          <div className="grid content-start gap-1.5">
            <span className="text-[13px] font-semibold text-ink-800">Meals served</span>
            <div className="flex flex-wrap gap-3 pt-2">
              {MEALS.map((m) => (
                <label key={m.id} className="flex items-center gap-2 text-sm">
                  <input type="checkbox" className="h-4 w-4 accent-[var(--color-brand)]" disabled={!editable || !form} checked={Boolean(form?.meals.includes(m.id))} onChange={() => toggleMeal(m.id)} />
                  {m.label}
                </label>
              ))}
            </div>
          </div>
        </div>
        {query.data?.updatedAt ? <p className="text-xs text-ink-500">Last changed {formatDateTime(query.data.updatedAt)}</p> : null}
      </Card>

      {query.isLoading ? <div className="mt-5"><TableSkeleton rows={4} /></div> : null}
      {query.isError ? <div className="mt-5"><ErrorState message={query.error.message} onRetry={query.refetch} /></div> : null}

      {form ? (
        <div className="mt-5 grid gap-4">
          {editable ? <p className="text-sm text-ink-600">Type straight into the menu below. Join dishes with “+” and each goes on its own line.</p> : null}
          <MenuPoster
            meals={form.meals}
            grid={form.grid}
            timings={form.timings}
            note={form.note}
            today={todayKey}
            propertyName={list.find((p) => p._id === propertyId)?.name}
            editable={editable && editing}
            onChange={setCell}
            onTime={(meal, value) => setForm((f) => ({ ...f, timings: { ...f.timings, [meal]: value } }))}
            onNote={(note) => setForm((f) => ({ ...f, note }))}
          />
          {editable ? (
            <Card className="flex flex-wrap items-center justify-between gap-3 p-4">
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4 accent-[var(--color-brand)]" checked={notify} onChange={(e) => setNotify(e.target.checked)} /> Tell residents in the app that the menu changed</label>
              <Button loading={save.isPending} disabled={!form.meals.length} onClick={() => save.mutate()}>Save menu</Button>
            </Card>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
