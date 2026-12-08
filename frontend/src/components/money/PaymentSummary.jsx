import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { QRCodeSVG } from 'qrcode.react'
import { bookingApi } from '../../services/apis'
import { Card } from '../ui'
import { useAuthStore } from '../../store/authStore'
import { ROLES } from '../../config/permissions'
import { formatINR } from '../../utils/format'

const upiLink = ({ upiId, name, amount, note }) =>
  `upi://pay?${new URLSearchParams({ pa: upiId, pn: name || 'Livana Living', am: String(amount), cu: 'INR', tn: note.slice(0, 60) })}`

// A QR code the person scans with any UPI app. `options` are the amounts it can ask for.
export function UpiQr({ propertyId, options, note }) {
  const user = useAuthStore((s) => s.user)
  const choices = options.filter((o, i) => o.amount > 0 && options.findIndex((x) => x.amount === o.amount) === i)
  const [chosen, setChosen] = useState('')
  const option = choices.find((o) => o.label === chosen) || choices[0]
  const query = useQuery({ queryKey: ['booking-upi', propertyId], queryFn: () => bookingApi.upi(propertyId), enabled: Boolean(propertyId), retry: false })
  const upi = query.data

  if (!option) return null
  return (
    <Card className="grid gap-4 p-5">
      <h2 className="font-display text-xl text-ink-950">Pay by UPI</h2>
      {choices.length > 1 ? (
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Amount for the QR code">
          {choices.map((o) => (
            <button key={o.label} type="button" role="radio" aria-checked={o === option} onClick={() => setChosen(o.label)} className={`rounded-full border px-3 py-1.5 text-sm ${o === option ? 'border-brand bg-brand-soft font-semibold text-brand' : 'border-line text-ink-700'}`}>
              {o.label} · {formatINR(o.amount)}
            </button>
          ))}
        </div>
      ) : null}
      {query.isError ? <p className="text-sm text-danger">{query.error.message}</p> : null}
      {upi?.upiId ? (
        <div className="flex flex-wrap items-center gap-5">
          {/* QR codes need a white background in both themes. */}
          <div className="rounded-xl bg-white p-3"><QRCodeSVG value={upiLink({ upiId: upi.upiId, name: upi.accountName, amount: option.amount, note })} size={176} title={`UPI QR code for ${formatINR(option.amount)}`} /></div>
          <div className="min-w-0 text-sm text-ink-700">
            <p className="font-display text-3xl text-ink-950">{formatINR(option.amount)}</p>
            <p className="mt-1">{option.label}</p>
            <p className="mt-2 break-all">UPI ID: <strong className="text-ink-950">{upi.upiId}</strong>{upi.accountName ? ` · ${upi.accountName}` : ''}</p>
            <p className="mt-2 text-xs text-ink-500">After they pay, enter the amount and transaction ID above and check the money has reached your account.</p>
          </div>
        </div>
      ) : null}
      {upi && !upi.upiId && upi.qrImageUrl ? <div className="grid gap-2 text-sm"><img src={upi.qrImageUrl} alt="Payment QR code" className="w-48 rounded-xl bg-white p-2" /><p>Ask them to pay {formatINR(option.amount)}.</p></div> : null}
      {upi && !upi.upiId && !upi.qrImageUrl ? (
        <p className="text-sm text-warning">No UPI ID is saved for this property. {user?.role === ROLES.BUSINESS_OWNER ? <Link to="/payment-settings" className="underline">Add it in Payment settings.</Link> : 'Ask the owner to add it in Payment settings.'}</p>
      ) : null}
    </Card>
  )
}

const Line = ({ label, value, strong, muted }) => (
  <div className={`flex justify-between gap-3 py-1.5 ${strong ? 'border-t border-line pt-2.5 text-base font-semibold text-ink-950' : muted ? 'text-ink-500' : 'text-ink-700'}`}><span>{label}</span><span>{value}</span></div>
)

// What the new person pays: rent and deposit, less the token, with a QR code.
// `received` means the token is already in hand, so only the balance is left to pay.
export function PaymentSummary({ propertyId, rent, deposit, token, note, received }) {
  const total = rent + deposit
  const balance = Math.max(0, total - token)
  if (!total && !token) return null

  return (
    <>
      <Card className="p-5 text-sm">
        <h2 className="mb-2 font-display text-xl text-ink-950">Total amount</h2>
        <Line label="Monthly rent" value={formatINR(rent)} />
        <Line label="Security deposit (refundable)" value={formatINR(deposit)} />
        <Line label="Total" value={formatINR(total)} strong />
        {token > 0 ? <Line label={received ? 'Less token amount received' : 'Less token amount'} value={`− ${formatINR(token)}`} /> : null}
        <Line label="Balance to pay" value={formatINR(balance)} strong />
        {token > 0 && rent > 0 ? <Line label="First month’s rent left after the token" value={formatINR(Math.max(0, rent - token))} muted /> : null}
        {total > 0 && token > total ? <p className="mt-2 text-danger" role="alert">The token amount is more than the rent and deposit together.</p> : null}
      </Card>
      <UpiQr
        propertyId={propertyId}
        note={note || 'Booking'}
        options={received ? [{ label: 'Balance', amount: balance }] : [{ label: 'Token amount', amount: token }, { label: 'Total', amount: total }, { label: 'Balance', amount: balance }]}
      />
    </>
  )
}
