import { ExternalLink } from 'lucide-react'
import { DOC_KINDS } from './KycUploads'
import { formatDate } from '../../utils/format'

// The saved photo and ID files as pictures; each opens full size.
export function DocumentThumbs({ documents = [], fileUrl }) {
  return (
    <ul className="flex flex-wrap gap-4">
      {documents.map((d) => {
        const label = DOC_KINDS[d.kind]?.label || 'Document'
        return (
          <li key={d._id} className="w-32">
            <a href={fileUrl(d._id)} target="_blank" rel="noreferrer" className="group grid gap-1.5" aria-label={`Open ${label}`}>
              {d.mimeType?.startsWith('image/') ? (
                <img src={fileUrl(d._id)} alt={label} loading="lazy" className="h-32 w-32 rounded-xl border border-line object-cover group-hover:border-brand" />
              ) : (
                <span className="flex h-32 w-32 items-center justify-center rounded-xl border border-line text-sm font-bold text-ink-500 group-hover:border-brand">PDF</span>
              )}
              <span className="text-xs font-semibold text-ink-950">{label}</span>
              <span className="inline-flex items-center gap-1 text-xs text-ink-500">{formatDate(d.uploadedAt)} <ExternalLink size={11} /></span>
            </a>
          </li>
        )
      })}
    </ul>
  )
}
