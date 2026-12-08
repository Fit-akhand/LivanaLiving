// Everyone a resident can call about their stay: each manager of the property, with a call button.
import { Phone } from 'lucide-react'
import { Button } from '../ui'
import { Modal } from '../modals/Modal'
import { Avatar } from '../profile/Avatar'

export function ContactsModal({ open, onClose, contacts = [] }) {
  return (
    <Modal open={open} title={contacts.length > 1 ? 'Call a manager' : 'Call your manager'} onClose={onClose}>
      {contacts.length ? (
        <ul className="grid gap-3">
          {contacts.map((c) => (
            <li key={`${c.name}-${c.phone}`} className="flex flex-wrap items-center gap-3 rounded-xl border border-line p-3">
              <Avatar name={c.name} size={44} />
              <div className="min-w-0 flex-1 basis-40">
                <p className="truncate font-semibold text-ink-950">{c.name}</p>
                <p className="text-xs text-ink-600">{c.role}</p>
                <p className="tabular text-sm text-ink-800">{c.phone}</p>
              </div>
              <a href={`tel:${c.phone}`}><Button size="sm"><Phone size={15} /> Call</Button></a>
            </li>
          ))}
        </ul>
      ) : <p className="text-sm text-ink-600">Please speak to the staff at your property.</p>}
    </Modal>
  )
}
