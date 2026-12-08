// WhatsApp only delivers a business's own messages as templates that Meta has approved. Each entry here is the
// wording to submit in Twilio, and how the app fills its numbered blanks when sending.
//
// Meta's rules, kept by every entry (and checked by the tests): a template does not begin or end with a blank,
// has enough fixed words around its blanks, and the filled-in values contain no line breaks.

const inr = (n) => `Rs. ${Number(n || 0).toLocaleString('en-IN')}`
const date = (d) => (d ? new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }) : null)
const lower = (value) => String(value || '').replaceAll('_', ' ').toLowerCase()

// A value fit for a template blank: one line, never empty, not too long.
export const cleanValue = (value, fallback = '-') => {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim()
  if (!text) return fallback
  return text.length > 300 ? `${text.slice(0, 297)}...` : text
}

// `blanks` is a list of [what it holds, example, how to read it from the message details].
const template = (type, label, to, body, blanks, extra = {}) => ({ type, label, to, category: 'UTILITY', body, blanks, ...extra })

export const WHATSAPP_TEMPLATES = {
  rent_due_soon: template('RENT_REMINDER', 'Rent due soon', 'Resident',
    'Hi {{1}}, this is a reminder that your rent of {{2}} for {{3}} at {{4}} is due on {{5}}. Please pay on time and share the payment reference with us. Thank you, Livana Living.',
    [['First name', 'Asha', (v) => v.name], ['Amount', 'Rs. 8,000', (v) => inr(v.balance)], ['Month', '2026-12', (v) => v.billingMonth], ['Property', 'Green Residency', (v) => v.property], ['Due date', '05 Dec 2026', (v) => date(v.dueDate)]],
    { when: (v) => v.daysLeft > 0 }),
  rent_due_today: template('RENT_REMINDER', 'Rent due today', 'Resident',
    'Hi {{1}}, your rent of {{2}} for {{3}} at {{4}} is due today. Please pay now and share the payment reference with us. Thank you, Livana Living.',
    [['First name', 'Asha', (v) => v.name], ['Amount', 'Rs. 8,000', (v) => inr(v.balance)], ['Month', '2026-12', (v) => v.billingMonth], ['Property', 'Green Residency', (v) => v.property]],
    { when: (v) => !(v.daysLeft > 0) }),
  rent_overdue: template('RENT_OVERDUE', 'Rent overdue', 'Resident',
    'Hi {{1}}, your rent of {{2}} for {{3}} at {{4}} was due on {{5}} and is now overdue. Number of days late: {{6}}. Please pay as soon as possible. Thank you, Livana Living.',
    [['First name', 'Asha', (v) => v.name], ['Amount', 'Rs. 8,000', (v) => inr(v.balance)], ['Month', '2026-11', (v) => v.billingMonth], ['Property', 'Green Residency', (v) => v.property], ['Due date', '05 Nov 2026', (v) => date(v.dueDate)], ['Days late', '3', (v) => v.daysOverdue]]),
  payment_verified: template('PAYMENT_VERIFIED', 'Payment verified', 'Resident',
    'Hi {{1}}, we have received and verified your payment of {{2}} for {{3}}. Your receipt number is {{4}}. Thank you for paying, Livana Living.',
    [['First name', 'Asha', (v) => v.name], ['Amount', 'Rs. 8,000', (v) => inr(v.amount)], ['Month', '2026-12', (v) => v.billingMonth], ['Receipt number', 'LL-2026-000123', (v) => v.receiptNumber]]),
  payment_to_verify: template('PAYMENT_RECEIVED', 'Payment to verify', 'Owner and managers',
    'Payment waiting for your check: {{1}} says they paid {{2}} for {{3}} at {{4}} with transaction number {{5}}. Please confirm it in your bank and then verify it in Livana Living app.',
    [['Resident', 'Asha Rao', (v) => v.name], ['Amount', 'Rs. 8,000', (v) => inr(v.amount)], ['Month', '2026-12', (v) => v.billingMonth], ['Property', 'Green Residency', (v) => v.property], ['Transaction number', '433112345678', (v) => v.reference]]),
  payment_rejected: template('PAYMENT_REJECTED', 'Payment rejected', 'Resident',
    'Hi {{1}}, we could not verify your payment of {{2}} for {{3}}. Reason given: {{4}}. Please check the details and submit your payment again in the app. Thank you, Livana Living.',
    [['First name', 'Asha', (v) => v.name], ['Amount', 'Rs. 8,000', (v) => inr(v.amount)], ['Month', '2026-12', (v) => v.billingMonth], ['Reason', 'Amount does not match', (v) => v.reason || 'not given']]),
  complaint_new: template('COMPLAINT_CREATED', 'New complaint', 'Owner and managers',
    'A new complaint has been raised at {{1}} with priority {{2}}. Subject: {{3}}. Raised by {{4}}. Please open Livana Living app to assign and resolve it.',
    [['Property', 'Green Residency', (v) => v.property], ['Priority', 'high', (v) => lower(v.priority)], ['Subject', 'Fan not working', (v) => v.title], ['Raised by', 'Asha Rao', (v) => v.name]]),
  complaint_update: template('COMPLAINT_STATUS_CHANGED', 'Complaint update', 'Resident',
    'Hi {{1}}, there is an update on your complaint titled {{2}}. Its status is now {{3}}. You can see the details in Livana Living app.',
    [['First name', 'Asha', (v) => v.name], ['Complaint', 'Fan not working', (v) => v.title], ['Status', 'resolved', (v) => lower(v.status)]]),
  announcement: template('ANNOUNCEMENT', 'Announcement', 'Residents',
    'Notice from your accommodation. Subject: {{1}}. Details: {{2}}. For any question please contact the management through Livana Living.',
    [['Subject', 'Water supply', (v) => v.title], ['Message', 'Water will be off from 10 to 12 tomorrow', (v) => v.message]],
    { note: 'Meta may treat free-text notices as marketing and refuse the utility category.' }),
  daily_summary: template('DAILY_DIGEST', 'Daily summary', 'Owner',
    'Your daily summary for {{1}} is ready. Overdue rent is {{2}} from this many residents: {{3}}. Rent still pending this month is {{4}}. Payments waiting for verification: {{5}}. Open complaints: {{6}}. See Livana Living for details.',
    [['Date', '26 Nov', (v) => v.date], ['Overdue amount', 'Rs. 24,000', (v) => inr(v.overdueAmount)], ['Residents overdue', '3', (v) => v.overdueCount], ['Pending this month', 'Rs. 56,000', (v) => inr(v.pendingAmount)], ['Payments to verify', '2', (v) => v.pendingPayments], ['Open complaints', '1', (v) => v.openComplaints]]),
  account_invite: template('INVITE', 'Invitation to join', 'Resident, manager or staff',
    'Hi {{1}}, you have been invited by {{2}} to join {{3}} on Livana Living as {{4}}. Open this link to set up your account: {{5}} The link is only for you, so please do not share it.',
    [['Name', 'Asha', (v) => v.name], ['Invited by', 'Meera', (v) => v.inviter || 'the management'], ['Property', 'Green Residency', (v) => v.property || 'our property'], ['Role', 'a resident', (v) => v.role], ['Link', 'https://example.com/invite/abc', (v) => v.link]]),
  agreement_ending: template('AGREEMENT_ENDING', 'Agreement ending next month', 'Resident',
    'Hi {{1}}, your agreement at {{2}} ends on {{3}}. If you plan to leave, please tell us now by giving notice in the app or by contacting {{4}}. If you wish to stay, we will renew your agreement. Thank you, Livana Living.',
    [['First name', 'Asha', (v) => v.name], ['Property', 'Green Residency', (v) => v.property], ['End date', '31 December 2026', (v) => v.endDate], ['Contact', 'office@example.com', (v) => v.contact || 'the management']]),
  agreement_summary: template('AGREEMENT_SUMMARY', 'Agreements ending (monthly count)', 'Owner and managers',
    'Monthly agreement update from Livana Living. Agreements ending in {{1}}: {{2}}. Still to end this month: {{3}}. Already ended and not renewed: {{4}}. Open the Agreements ending page to see the names.',
    [['Next month', 'December 2026', (v) => v.nextMonthName], ['Ending next month', '4', (v) => v.nextMonth], ['Ending this month', '1', (v) => v.thisMonth], ['Already ended', '2', (v) => v.ended]]),
  move_out_notice: template('MOVE_OUT_NOTICE', 'Move-out notice', 'Owner and managers',
    'Move-out notice received from {{1}} of {{2}}, room {{3}}. They plan to leave on {{4}}. Reason: {{5}}. Days short of the notice period: {{6}}. Please check it in Livana Living.',
    [['Resident', 'Asha Rao', (v) => v.name], ['Property', 'Green Residency', (v) => v.property], ['Room', '101', (v) => v.room], ['Move-out date', '31 Dec 2026', (v) => date(v.moveOutDate)], ['Reason', 'Job change', (v) => v.reason || 'not given'], ['Days short', '0', (v) => v.shortBy || 0]]),
  enquiry_new: template('ENQUIRY_NEW', 'New enquiry', 'Owner and managers',
    'New enquiry for {{1}} from {{2}}, phone {{3}}. Sharing wanted: {{4}}. Preferred move-in date: {{5}}. Please contact them soon to arrange a visit.',
    [['Property', 'Green Residency', (v) => v.property], ['Name', 'Rohit Jain', (v) => v.name], ['Phone', '+919000000000', (v) => v.phone], ['Sharing', 'double', (v) => (v.sharing ? lower(v.sharing) : 'not said')], ['Move-in date', '01 Dec 2026', (v) => date(v.moveInDate) || 'not said']]),
  documents_verified: template('KYC_REVIEWED', 'Documents verified', 'Resident',
    'Hi {{1}}, your resident form and ID documents for {{2}} have been checked and verified. Thank you, Livana Living.',
    [['First name', 'Asha', (v) => v.name], ['Property', 'Green Residency', (v) => v.property]],
    { when: (v) => Boolean(v.approved) }),
  documents_need_fix: template('KYC_REVIEWED', 'Documents need a fix', 'Resident',
    'Hi {{1}}, your resident form for {{2}} needs a correction. Reason: {{3}}. Please open your link or the app and update it. Link: {{4}} Thank you, Livana Living.',
    [['First name', 'Asha', (v) => v.name], ['Property', 'Green Residency', (v) => v.property], ['Reason', 'The ID photo is blurred', (v) => v.reason], ['Link', 'https://example.com/r/abc', (v) => v.link || 'open the app']],
    { when: (v) => !v.approved }),
  resident_form_link: template('RESIDENT_FORM_LINK', 'Resident form link', 'Resident',
    'Hi {{1}}, welcome to {{2}}. Please fill in your resident form using this private link: {{3}} Thank you, Livana Living.',
    [['First name', 'Asha', (v) => v.name], ['Property', 'Green Residency', (v) => v.property], ['Link', 'https://example.com/r/abc', (v) => v.link]]),
  guest_request: template('GUEST_REQUEST', 'Guest waiting for approval', 'Resident',
    'Hi {{1}}, a visitor named {{2}} with phone {{3}} wants to visit you at {{4}} on {{5}}. Approve or decline here: {{6}} If you do not know this person, please decline.',
    [['First name', 'Asha', (v) => v.name], ['Visitor', 'Neha (friend)', (v) => [v.visitor, v.relation && `(${v.relation})`].filter(Boolean).join(' ')], ['Visitor phone', '+919000000000', (v) => v.visitorPhone], ['Property', 'Green Residency', (v) => v.property], ['Date and time', '26 Nov 2026 at 6 pm', (v) => [date(v.date), v.time].filter(Boolean).join(' at ')], ['Link', 'https://example.com/guest/abc', (v) => v.link]]),
  guest_pass: template('GUEST_APPROVED', 'Guest pass', 'Visitor',
    'Hi {{1}}, your visit has been approved by {{2}} for {{3}} on {{4}}. Show code {{5}} at the gate. Your pass is here: {{6}} Please carry a photo ID.',
    [['Visitor', 'Neha', (v) => v.name], ['Resident', 'Asha', (v) => v.resident], ['Property', 'Green Residency', (v) => v.property], ['Date', '26 Nov 2026', (v) => date(v.date)], ['Code', '482913', (v) => v.code], ['Link', 'https://example.com/pass/abc', (v) => v.link]]),
  test_message: template('TEST', 'Test message', 'Owner',
    'This is a test message from Livana Living. It confirms that your {{1}} notifications are working correctly.',
    [['Channel', 'WhatsApp', (v) => (v.channel === 'WHATSAPP' ? 'WhatsApp' : v.channel)]]),
}

export const templateKeyFor = (type, vars = {}) =>
  Object.keys(WHATSAPP_TEMPLATES).find((key) => WHATSAPP_TEMPLATES[key].type === type && (WHATSAPP_TEMPLATES[key].when?.(vars) ?? true)) || null

const render = (body, values) => body.replace(/\{\{(\d+)\}\}/g, (_, n) => values[n])

// What to send for one message: the owner's approved template id and the filled blanks. Null when no id is saved.
export const whatsappTemplate = ({ type, vars, settings }) => {
  const key = templateKeyFor(type, vars)
  const sid = key ? settings?.whatsappTemplates?.[key] : null
  if (!sid) return null
  const entry = WHATSAPP_TEMPLATES[key]
  const variables = Object.fromEntries(entry.blanks.map(([, , read], i) => [String(i + 1), cleanValue(read(vars))]))
  return { key, sid, variables, text: render(entry.body, variables) }
}

// For the settings screen: everything needed to create each template in Twilio.
export const templateCatalogue = () =>
  Object.entries(WHATSAPP_TEMPLATES).map(([key, t]) => ({
    key,
    label: t.label,
    to: t.to,
    category: t.category,
    body: t.body,
    note: t.note || null,
    blanks: t.blanks.map(([holds, example], i) => ({ number: i + 1, holds, example })),
  }))
