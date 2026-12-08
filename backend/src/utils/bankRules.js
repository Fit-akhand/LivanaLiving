// Format checks for the bank account and UPI ID that residents pay into. The messages never repeat what was
// typed, so a value cannot reach a log through an error.

export const BANK_FIELDS = ['accountHolderName', 'accountNumber', 'ifsc', 'bankName']

export const BANK_LABELS = {
  upiId: 'UPI ID',
  accountName: 'UPI account name',
  accountHolderName: 'Account holder name',
  accountNumber: 'Account number',
  ifsc: 'IFSC',
  bankName: 'Bank name',
  qrImageUrl: 'QR picture link',
  qrImageData: 'QR picture',
  paymentInstructions: 'Instructions',
  isEnabled: 'Shown to residents',
}

const tidy = (value) => String(value ?? '').replace(/\s+/g, ' ').trim()

export const cleanAccountNumber = (value) => String(value ?? '').replace(/[\s-]/g, '')
export const cleanIfsc = (value) => String(value ?? '').replace(/\s/g, '').toUpperCase()

// Indian bank account numbers are 9 to 18 digits.
export const isAccountNumber = (value) => /^\d{9,18}$/.test(value) && !/^0+$/.test(value)
// Four letters for the bank, a zero, then six letters or digits for the branch.
export const isIfsc = (value) => /^[A-Z]{4}0[A-Z0-9]{6}$/.test(value)
export const isHolderName = (value) => /^(?=.*\p{L})[\p{L}\p{M}0-9 .,&'()/-]{2,100}$/u.test(tidy(value))
export const isBankName = (value) => /^(?=.*\p{L})[\p{L}\p{M}0-9 .,&'()-]{2,100}$/u.test(tidy(value))
export const isUpiId = (value) => /^[A-Za-z0-9._-]{2,256}@[A-Za-z][A-Za-z0-9.-]{1,63}$/.test(String(value ?? '').trim())

// The QR picture the owner uploads: a small PNG, JPG or WEBP kept with the settings as a data URL (up to 400 KB).
export const QR_MAX_BYTES = 400 * 1024
const QR_TYPES = { 'image/png': (b) => b.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])), 'image/jpeg': (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff, 'image/webp': (b) => b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP' }
export const isQrDataUrl = (value) => {
  const match = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(String(value ?? ''))
  if (!match) return false
  const bytes = Buffer.from(match[2], 'base64')
  return bytes.length >= 12 && bytes.length <= QR_MAX_BYTES && QR_TYPES[match[1]](bytes)
}

// What residents and staff are given: the uploaded picture when there is one, otherwise the link. The raw
// upload is never sent under its own name.
export const qrOf = (settings) => settings?.qrImageData || settings?.qrImageUrl || null

// Bank details are only useful complete: all four, or none.
export const missingBankFields = (settings) => {
  const filled = BANK_FIELDS.filter((field) => settings?.[field])
  return filled.length === 0 || filled.length === BANK_FIELDS.length ? [] : BANK_FIELDS.filter((field) => !settings?.[field])
}

export const maskAccountNumber = (value) => (value ? `••••${String(value).slice(-4)}` : null)

// The differences to keep in the change record. Account numbers are kept as the last four digits only.
export const settingsChanges = (before, after) =>
  Object.keys(BANK_LABELS).flatMap((field) => {
    const from = before?.[field] ?? null
    const to = after?.[field] ?? null
    if (from === to) return []
    // The picture itself is never copied into the record.
    const show = (value) => (field === 'accountNumber' ? maskAccountNumber(value) : field === 'qrImageData' ? (value ? 'a picture' : null) : value)
    return [{ field, label: BANK_LABELS[field], from: show(from), to: show(to) }]
  })

// What a resident is shown to pay into.
export const bankDetailsOf = (settings) =>
  settings && BANK_FIELDS.every((field) => settings[field])
    ? Object.fromEntries(BANK_FIELDS.map((field) => [field, settings[field]]))
    : null
