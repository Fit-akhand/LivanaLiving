import { Copy } from 'lucide-react'
import { Badge, Button, Card, Field, Input } from '../../components/ui'
import { toast } from '../../store/toastStore'
import { isTemplateId } from '../../utils/whatsapp'

const copy = (text) =>
  navigator.clipboard.writeText(text).then(
    () => toast.success('Copied.'),
    () => window.prompt('Copy this text', text)
  )

function Template({ template, value, onChange }) {
  const id = value.trim()
  const wrong = Boolean(id) && !isTemplateId(id)
  const tone = wrong ? 'danger' : id ? 'success' : 'warning'

  return (
    <details className="py-1">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 py-2">
        <span>
          <span className="block text-sm font-medium text-ink-950">{template.label}</span>
          <span className="block text-xs text-ink-600">To: {template.to}</span>
        </span>
        <Badge tone={tone}>{wrong ? 'Check id' : id ? 'Id added' : 'Not added'}</Badge>
      </summary>
      <div className="grid gap-3 pb-4">
        <div className="rounded-[10px] border border-line bg-ink-50 p-3">
          <p className="break-words text-sm leading-6 text-ink-800">{template.body}</p>
          <Button type="button" variant="secondary" size="sm" className="mt-2" onClick={() => copy(template.body)}>
            <Copy size={15} /> Copy wording
          </Button>
        </div>
        <div>
          <p className="text-xs font-semibold text-ink-800">Sample values Twilio will ask for</p>
          <ul className="mt-1 grid gap-0.5 text-xs text-ink-600">
            {template.blanks.map((b) => (
              <li key={b.number} className="break-words">{`{{${b.number}}}`} {b.holds}: <span className="text-ink-950">{b.example}</span></li>
            ))}
          </ul>
        </div>
        {template.note ? <p className="text-xs text-ink-600">{template.note}</p> : null}
        <Field label="Approved template id" htmlFor={`wa-${template.key}`} error={wrong ? 'The id starts with HX and is 34 characters long.' : undefined} hint="Paste it after WhatsApp approves the template.">
          <Input id={`wa-${template.key}`} value={value} placeholder="HX…" autoComplete="off" spellCheck={false} onChange={(e) => onChange(e.target.value)} />
        </Field>
      </div>
    </details>
  )
}

export function WhatsAppTemplates({ templates, ids, onChange, freeText }) {
  if (!templates.length) return null
  const added = templates.filter((t) => isTemplateId(ids[t.key] || '')).length

  return (
    <Card className="p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-display text-xl text-ink-950">WhatsApp templates</h2>
        <Badge tone={added === templates.length ? 'success' : 'warning'}>{added} of {templates.length} added</Badge>
      </div>
      <p className="mt-0.5 text-sm text-ink-600">
        WhatsApp delivers these messages only after it has approved their wording.
        {freeText ? ' This server is set to send plain text where no template is added, which suits testing only.' : ' A message without an approved template is not sent on WhatsApp, and the history below says so.'}
      </p>
      <ol className="mt-3 list-decimal space-y-1 pl-5 text-sm text-ink-800">
        <li>In Twilio, open Content Template Builder and create a text template for a message below.</li>
        <li>Paste the wording exactly, add the sample values, choose the category Utility and submit it for WhatsApp approval.</li>
        <li>When it is approved, paste its id (it starts with HX) here and press Save settings.</li>
      </ol>
      <div className="mt-3 divide-y divide-line">
        {templates.map((t) => (
          <Template key={t.key} template={t} value={ids[t.key] || ''} onChange={(v) => onChange(t.key, v)} />
        ))}
      </div>
    </Card>
  )
}
