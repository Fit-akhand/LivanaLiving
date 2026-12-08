// "Re-invite": gives someone a new link to choose a new password. Their old password and sign-ins stop, and their
// records and rights stay. Asks first, then hands over the link.
import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { Button } from './index'
import { InviteShare } from './InviteShare'
import { Modal } from '../modals/Modal'
import { toast } from '../../store/toastStore'

export function ReinviteButton({ send, name, phone, role, property, inviter, label = 'Re-invite', variant = 'secondary' }) {
  const [open, setOpen] = useState(false)
  const [link, setLink] = useState('')
  const make = useMutation({
    mutationFn: send,
    onSuccess: (data) => {
      const url = data?.invitationLink || data?.invitationUrl
      if (!url) return toast.error('The link was made but did not come back. Try again.')
      setLink(url)
      return toast.success('New invitation link created.')
    },
    onError: (e) => toast.error(e.message),
  })
  const close = () => { setOpen(false); setLink('') }

  return (
    <>
      <Button variant={variant} onClick={() => setOpen(true)}>{label}</Button>
      <Modal
        open={open}
        title={`Invite ${name || 'this person'} again`}
        onClose={close}
        footer={link ? <Button onClick={close}>Done</Button> : <><Button variant="secondary" onClick={close}>Cancel</Button><Button variant="danger" loading={make.isPending} onClick={() => make.mutate()}>Yes, invite again</Button></>}
      >
        {link ? <InviteShare link={link} name={name} phone={phone} role={role} property={property} inviter={inviter} /> : (
          <div className="grid gap-2 text-sm text-ink-700">
            <p>This removes {name || 'their'} old password and signs them out everywhere. They will use a new link to choose a new password.</p>
            <p>Their records, rights and history stay as they are. Use it when someone has lost their password or their phone.</p>
          </div>
        )}
      </Modal>
    </>
  )
}
