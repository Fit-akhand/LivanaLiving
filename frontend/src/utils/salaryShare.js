// Words and tables built from a salary: the WhatsApp message for a paid slip, and the two CSV files.
// Plain functions with no imports, so the backend tests can run them too.

const rupees = (n) => `₹${Math.round(Number(n) || 0).toLocaleString('en-IN')}`
const dmy = (day) => (day ? `${day.slice(8, 10)}/${day.slice(5, 7)}/${day.slice(0, 4)}` : '')
const monthWords = (month) => new Date(`${month}-01T00:00:00Z`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' })

// How a salary was paid, in the same words on the slip and in the message.
export const PAID_BY = { CASH: 'cash', UPI: 'UPI', BANK_TRANSFER: 'bank transfer', OTHER: 'other' }

// 10 digits get 91 in front. Anything else with digits is used as it is. No digits: null.
export const whatsappNumber = (phone) => {
  const digits = String(phone || '').replace(/\D/g, '')
  if (!digits) return null
  return digits.length === 10 ? `91${digits}` : digits
}

export const paidLine = (p) => `Paid on ${dmy(p.paidOn)} by ${PAID_BY[p.paymentMethod] || 'other'}${p.reference ? ` (ref ${p.reference})` : ''}.`

export const salaryMessage = (p) => {
  const earned = p.payType === 'DAILY' ? `${p.payableDays} days` : `${p.payableDays} of ${p.daysInMonth} days`
  return [
    `Hi ${p.employee?.name}, your salary for ${monthWords(p.month)} at ${p.property?.name}:`,
    `Earned (${earned}): ${rupees(p.grossPay)}`,
    p.bonus ? `Bonus: ${rupees(p.bonus)}` : null,
    p.deductions ? `Deductions: − ${rupees(p.deductions)}` : null,
    p.advanceRecovered ? `Advance taken back: − ${rupees(p.advanceRecovered)}` : null,
    p.alreadyPaid ? `Already paid: − ${rupees(p.alreadyPaid)}` : null,
    `Net pay: ${rupees(p.netPay)}`,
    paidLine(p),
  ].filter(Boolean).join('\n')
}

// The chat opens with the message already written; the person presses send.
export const whatsappLink = (p) => `https://wa.me/${whatsappNumber(p.employee?.phone) || ''}?text=${encodeURIComponent(salaryMessage(p))}`

// ------------------------------------------------------------------- CSV

export const SALARY_COLUMNS = [
  ['employee', 'Employee'], ['role', 'Role'], ['property', 'Property'], ['daysPaid', 'Days paid'], ['daysInMonth', 'Days in month'],
  ['present', 'Present'], ['half', 'Half days'], ['absent', 'Absent'], ['leave', 'Paid leave'], ['earned', 'Earned (₹)'], ['bonus', 'Bonus (₹)'],
  ['deductions', 'Deductions (₹)'], ['advance', 'Advance taken back (₹)'], ['already', 'Already paid (₹)'], ['net', 'Net pay (₹)'], ['status', 'Status'],
  ['paidOn', 'Paid on'], ['paidBy', 'Paid by'], ['reference', 'Reference'],
]

const whole = (n) => Math.round(Number(n) || 0)
const sentence = (word) => word.charAt(0).toUpperCase() + word.slice(1)

export const salaryRows = (payrolls) => payrolls.map((p) => ({
  employee: p.employee?.name || '', role: p.employee?.designation || '', property: p.property?.name || '',
  daysPaid: p.payableDays, daysInMonth: p.daysInMonth, present: p.presentDays, half: p.halfDays, absent: p.absentDays, leave: p.paidLeaves,
  earned: whole(p.grossPay), bonus: whole(p.bonus), deductions: whole(p.deductions), advance: whole(p.advanceRecovered), already: whole(p.alreadyPaid), net: whole(p.netPay),
  status: p.status === 'PAID' ? 'Paid' : 'To pay', paidOn: p.status === 'PAID' ? dmy(p.paidOn) : '',
  paidBy: p.status === 'PAID' ? sentence(PAID_BY[p.paymentMethod] || 'other') : '', reference: p.reference || '',
}))

const SHORT = { PRESENT: 'P', ABSENT: 'A', HALF_DAY: 'H', PAID_LEAVE: 'L', WEEKLY_OFF: 'W' }

// One person's month: a letter for each day, and the totals. "—" is a day worked but not marked (not "-", which
// a spreadsheet could read as a formula). An unmarked day that is the weekly off is W, as the salary counts it.
export const registerRow = (row, { month, last, today }) => {
  const days = Number(last.slice(8))
  const totals = { present: 0, half: 0, absent: 0, leave: 0, off: 0, none: 0 }
  const cells = {}
  for (let n = 1; n <= days; n++) {
    const day = `${month}-${String(n).padStart(2, '0')}`
    const key = String(n).padStart(2, '0')
    if (day < row.joinDate || (row.leftDate && day > row.leftDate) || day > today) { cells[key] = ''; continue }
    const status = row.marks?.[day] || (row.weeklyOff != null && new Date(`${day}T00:00:00`).getDay() === row.weeklyOff ? 'WEEKLY_OFF' : null)
    cells[key] = status ? SHORT[status] : '—'
    if (status === 'PRESENT') totals.present++
    else if (status === 'HALF_DAY') totals.half++
    else if (status === 'ABSENT') totals.absent++
    else if (status === 'PAID_LEAVE') totals.leave++
    else if (status === 'WEEKLY_OFF') totals.off++
    else totals.none++
  }
  return { name: row.name, role: row.designation, property: row.propertyName, ...cells, ...totals }
}

export const registerColumns = (last) => [
  ['name', 'Name'], ['role', 'Role'], ['property', 'Property'],
  ...Array.from({ length: Number(last.slice(8)) }, (_, i) => [String(i + 1).padStart(2, '0'), String(i + 1).padStart(2, '0')]),
  ['present', 'Present'], ['half', 'Half day'], ['absent', 'Absent'], ['leave', 'Paid leave'], ['off', 'Weekly off'], ['none', 'Not marked'],
]

export const registerRows = (register) => register.rows.map((row) => registerRow(row, register))
