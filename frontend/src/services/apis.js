import { compressImage } from '../utils/imageCompress'
import { apiClient, asArray, pickData, pickList, unwrap } from './apiClient'

function flattenKeys(keys) {
  if (!keys.length) return []
  if (keys.length === 1 && Array.isArray(keys[0])) return keys[0]
  return keys
}

const get = async (url, params, ...keys) =>
  pickData(unwrap(await apiClient.get(url, { params })), ...flattenKeys(keys))

const getList = async (url, params, ...keys) =>
  pickList(unwrap(await apiClient.get(url, { params })), ...flattenKeys(keys))

const mutate = async (method, url, body, ...keys) =>
  pickData(unwrap(await apiClient[method](url, body)), ...flattenKeys(keys))

// Saving money: the form's own key goes along, so pressing Save twice saves once (see utils/saveKey).
const saveMoney = async (key, method, url, body, ...keys) =>
  pickData(unwrap(await apiClient[method](url, body, key ? { headers: { 'Idempotency-Key': key } } : undefined)), ...flattenKeys(keys))

// Fetches a file with the sign-in and saves it under the name the server gave.
const saveBlob = async (url, params, fallback) => {
  const response = await apiClient.get(url, { params, responseType: 'blob' })
  const link = document.createElement('a')
  link.href = URL.createObjectURL(response.data)
  link.download = /filename="([^"]+)"/.exec(response.headers['content-disposition'] || '')?.[1] || fallback
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(link.href), 10000)
}

// The accountant's pages, and the owner's view of them.
export const accountsApi = {
  setup: () => get('/accounts/setup'),
  home: (params) => get('/accounts/home', params),
  expenses: (params) => get('/accounts/expenses', params),
  check: (items) => mutate('post', '/accounts/expenses/check', { items }),
  uncheck: (id) => mutate('post', `/accounts/expenses/${id}/uncheck`, {}),
  billUrl: (id, billId) => `${apiClient.defaults.baseURL}/accounts/expenses/${id}/bills/${billId}`,
  cash: (params) => get('/accounts/cash', params),
  count: (managerId, body) => mutate('post', `/accounts/cash/${managerId}/count`, body),
  bankAccounts: () => get('/accounts/bank/accounts'),
  addBankAccount: (name) => mutate('post', '/accounts/bank/accounts', { name }),
  changeBankAccount: (id, body) => mutate('patch', `/accounts/bank/accounts/${id}`, body),
  saveStatement: (body, key) => saveMoney(key, 'post', '/accounts/bank/statements', body),
  removeStatement: (id) => mutate('delete', `/accounts/bank/statements/${id}`),
  bankLines: (params) => get('/accounts/bank/lines', params),
  bankMissing: (params) => get('/accounts/bank/missing', params),
  bankChoices: (id) => get(`/accounts/bank/lines/${id}/entries`),
  chooseBankEntries: (id, keys) => mutate('put', `/accounts/bank/lines/${id}/entries`, { keys }),
  explainBankLine: (id, body) => mutate('put', `/accounts/bank/lines/${id}/reason`, body),
  clearBankLine: (id) => mutate('delete', `/accounts/bank/lines/${id}/answer`),
  months: (propertyId) => get(`/accounts/months/${propertyId}`),
  month: (propertyId, month) => get(`/accounts/months/${propertyId}/${month}`),
  monthStep: (propertyId, month, action, body) => mutate('post', `/accounts/months/${propertyId}/${month}/${action}`, body),
  monthExcel: (propertyId, month) => saveBlob(`/accounts/months/${propertyId}/${month}/excel`, undefined, `accounts-${month}.xlsx`),
  questions: () => get('/account-questions', undefined, 'questions'),
  ask: (body) => mutate('post', '/account-questions', body),
  write: (id, text) => mutate('post', `/account-questions/${id}/messages`, { text }),
  settle: (id) => mutate('post', `/account-questions/${id}/settle`, {}),
}

export const appStatusApi = { get: () => get('/app-status') }
export const adminApi = { control: () => get('/admin/control'), change: (body) => mutate('post', '/admin/control', body) }

export const accountantApi = {
  list: () => get('/accountants', undefined, 'accountants'),
  add: (body) => mutate('post', '/accountants', body),
  link: (id) => mutate('post', `/accountants/${id}/link`, {}),
  setProperties: (id, propertyIds) => mutate('put', `/accountants/${id}/properties`, { propertyIds }),
  setOn: (id, on) => mutate('patch', `/accountants/${id}/status`, { on }),
  remove: (id) => mutate('delete', `/accountants/${id}`),
  openLink: (token) => get(`/accountants/link/${token}`),
  useLink: (token, password) => mutate('post', `/accountants/link/${token}`, { password }),
}

export const cashApi = {
  everyone: () => get('/cash'),
  book: (params) => get('/cash/book', params),
  start: (managerId, body) => mutate('put', `/cash/start/${managerId}`, body),
  handOver: (body, key) => saveMoney(key, 'post', '/cash/handovers', body),
  answer: (id, body) => mutate('post', `/cash/handovers/${id}/answer`, body),
}

export const endOfDayApi = {
  list: (params) => get('/end-of-day', params),
  get: (propertyId, params) => get(`/end-of-day/${propertyId}`, params),
  close: (propertyId, body, key) => saveMoney(key, 'post', `/end-of-day/${propertyId}/close`, body),
  excel: (propertyId, day) => saveBlob(`/end-of-day/${propertyId}/excel`, { day }, `end-of-day-${day}.xlsx`),
}

export const propertyApi = {
  list: () => getList('/properties', undefined, 'properties'),
  cards: () => getList('/properties/cards', undefined, 'properties'),
  get: (id) => get(`/properties/${id}`, undefined, 'property'),
  create: (body) => mutate('post', '/properties', body, 'property'),
  update: (id, body) => mutate('put', `/properties/${id}`, body, 'property'),
  deactivate: (id) => mutate('patch', `/properties/${id}/deactivate`, {}, 'property'),
}

export const pricingApi = {
  get: (propertyId) => get(`/pricing/property/${propertyId}`),
  saveProperty: (propertyId, body) => mutate('put', `/pricing/property/${propertyId}`, body),
  saveRoom: (roomId, body) => mutate('put', `/pricing/room/${roomId}`, body),
  residents: (propertyId) => get(`/pricing/property/${propertyId}/residents`),
  applyRent: (propertyId, changes) => mutate('post', `/pricing/property/${propertyId}/residents`, { confirm: true, changes }),
}

export const idCheckApi = {
  status: () => get('/id-check/status'),
  pan: (body) => mutate('post', '/id-check/pan', body),
  startAadhaar: (body) => mutate('post', '/id-check/aadhaar', body),
  aadhaarResult: (id) => get(`/id-check/aadhaar/${id}`),
}

export const roomApi = {
  map: (params) => get('/rooms/map', params),
  addFloor: (body) => mutate('post', '/rooms/floors', body),
  removeFloor: (propertyId, floor) => apiClient.delete(`/rooms/floors/${propertyId}/${floor}`).then((r) => pickData(unwrap(r))),
  list: (params) => getList('/rooms', params, 'rooms'),
  get: (id) => get(`/rooms/${id}`, undefined, 'room'),
  create: (body) => mutate('post', '/rooms', body, 'room'),
  update: (id, body) => mutate('put', `/rooms/${id}`, body, 'room'),
  deactivate: (id) => apiClient.delete(`/rooms/${id}`).then(unwrap),
  remove: (id) => apiClient.delete(`/rooms/${id}/permanent`).then((r) => pickData(unwrap(r))),
}

export const bedApi = {
  listByProperty: (params) => getList('/beds', params, 'beds'),
  listByRoom: (roomId, params) => getList(`/beds/room/${roomId}`, params, 'beds'),
  get: (id) => get(`/beds/${id}`, undefined, 'bed'),
  create: (roomId, body) => mutate('post', `/beds/room/${roomId}`, body, 'bed'),
  update: (id, body) => mutate('put', `/beds/${id}`, body, 'bed'),
  deactivate: (id) => apiClient.delete(`/beds/${id}`).then(unwrap),
  remove: (id) => apiClient.delete(`/beds/${id}/permanent`).then((r) => pickData(unwrap(r))),
  // Adds the beds a room is missing, up to its capacity.
  fillRoom: (roomId) => mutate('post', `/beds/room/${roomId}/fill`, {}),
}

export const tenantApi = {
  list: (params) => getList('/tenants', params, 'tenants'),
  cards: (params) => getList('/tenants/cards', params, 'tenants'),
  get: (id) => get(`/tenants/${id}`, undefined, 'tenant'),
  create: (body) => mutate('post', '/tenants', body, 'tenant'),
  update: (id, body) => mutate('put', `/tenants/${id}`, body, 'tenant'),
  notice: (id, body) => mutate('post', `/tenants/${id}/notice`, body, 'tenant'),
  moveOut: (id, body) => mutate('post', `/tenants/${id}/move-out`, body, 'tenant'),
  invite: (id) => mutate('post', `/tenants/${id}/invite`, {}, 'invitationLink'),
  cancelNotice: (id) => mutate('post', `/tenants/${id}/notice/cancel`, {}, 'tenant'),
  acceptInvite: (body) => apiClient.post('/tenants/accept-invitation', body).then(unwrap),
}

export const allocationApi = {
  list: (params) => getList('/allocations', params, 'allocations'),
  get: (id) => get(`/allocations/${id}`, undefined, 'allocation'),
  create: (body) => mutate('post', '/allocations', body, 'allocation'),
  end: (id, body) => mutate('post', `/allocations/${id}/end`, body, 'allocation'),
  shift: (body) => mutate('post', '/allocations/shift', body),
  addExisting: (body) => mutate('post', '/allocations/existing', body),
  addExistingPaymentProof: async (paymentId, file) =>
    upload(`/allocations/existing/payments/${paymentId}/proof`, 'PROOF', await compressImage(file)),
}

export const bookingApi = {
  list: (params) => get('/bookings', params),
  beds: (params) => get('/bookings/beds', params),
  // What you may do with bookings, per property.
  access: () => get('/bookings/access'),
  upi: (propertyId) => get('/bookings/upi', { propertyId }),
  saveDetails: (id, body) => mutate('put', `/bookings/${id}/details`, body),
  upload: (id, kind, file) => upload(`/bookings/${id}/documents`, kind, file),
  removeDocument: (id, docId) => apiClient.delete(`/bookings/${id}/documents/${docId}`).then((r) => pickData(unwrap(r))),
  fileUrl: (id, docId) => `${apiClient.defaults.baseURL}/bookings/${id}/documents/${docId}/file`,
  get: (id) => get(`/bookings/${id}`),
  create: (body) => mutate('post', '/bookings', body),
  update: (id, body) => mutate('patch', `/bookings/${id}`, body),
  addReceipt: (id, body, key) => saveMoney(key, 'post', `/bookings/${id}/receipts`, body),
  confirm: (id) => mutate('patch', `/bookings/${id}/confirm`, {}),
  cancel: (id, body) => mutate('patch', `/bookings/${id}/cancel`, body),
  moveIn: (id, body) => mutate('post', `/bookings/${id}/move-in`, body),
  remove: (id) => apiClient.delete(`/bookings/${id}`).then((r) => pickData(unwrap(r))),
}

export const agreementApi = {
  ending: (params) => get('/agreements/ending', params),
}

export const onboardingApi = {
  incomplete: (params) => get('/onboarding', params),
  get: (tenantId) => get(`/onboarding/${tenantId}`),
  collectDeposit: (tenantId, body, key) => saveMoney(key, 'post', `/onboarding/${tenantId}/deposit-payments`, body),
}

export const rentApi = {
  toRemind: (params) => get('/rent/reminders', params),
  remind: (tenantIds) => mutate('post', '/rent/reminders', { tenantIds }),
  plans: (params) => getList('/rent/plans', params, 'rentPlans'),
  createPlan: (body) => mutate('post', '/rent/plans', body, 'rentPlan'),
  generateDue: (planId, body) => mutate('post', `/rent/plans/${planId}/due`, body, 'rentDue'),
  generateMonthly: (body) => mutate('post', '/rent/dues/generate', body),
  savePlan: (tenantId, body) => mutate('put', `/rent/tenant/${tenantId}/plan`, body),
  dues: (params) => getList('/rent/dues', params, 'dues'),
  // 50 at a time: { rows, total, more, totals }.
  duesPage: (params) => get('/rent/dues/page', params),
  // Rent + security one resident still has to pay.
  pending: (tenantId) => get(`/rent/pending/${tenantId}`),
  due: (id) => get(`/rent/dues/${id}`, undefined, 'due'),
  paymentInfo: (dueId) => get(`/rent/dues/${dueId}/payment-info`, undefined, 'paymentInfo'),
}

export const paymentApi = {
  collectable: (params) => get('/payments/collectable', params),
  recordedReferences: () => get('/payments/recorded-references'),
  list: (params) => getList('/payments', params, 'payments'),
  get: (id) => get(`/payments/${id}`, undefined, 'payment'),
  // 50 at a time: { rows, total, more, totals }.
  page: (params) => get('/payments/page', params),
  create: (body, key) => saveMoney(key, 'post', '/payments', body, 'payment'),
  collectMany: (body, key) => saveMoney(key, 'post', '/payments/collect-many', body),
  utr: (reference) => get('/payments/utr', { reference }),
  adjustDue: (dueId, body, key) => saveMoney(key, 'post', `/payments/dues/${dueId}/adjust`, body),
  fromSecurity: (dueId, body, key) => saveMoney(key, 'post', `/payments/dues/${dueId}/from-security`, body),
  verify: (id) => mutate('post', `/payments/${id}/verify`, {}, 'payment'),
  correct: (id, body) => mutate('patch', `/payments/${id}/correct`, body, 'payment'),
  reject: (id, body) => mutate('post', `/payments/${id}/reject`, body, 'payment'),
  tenantSummary: () => get('/payments/tenant/summary', undefined, 'information'),
  tenantCreate: (body, key) => saveMoney(key, 'post', '/payments/tenant', body, 'payment'),
  // The optional photo of a payment.
  addProof: async (id, file) => upload(`/payments/${id}/proof`, 'PROOF', await compressImage(file)),
  proofUrl: (id) => `${apiClient.defaults.baseURL}/payments/${id}/proof`,
  tenantHistory: async (params) => {
    const payload = unwrap(await apiClient.get('/payments/tenant/history', { params }))
    const data = payload.data || payload
    return {
      ...data,
      payments: asArray(data, 'payments'),
    }
  },
}

export const paymentSettingsApi = {
  history: (propertyId) => get(`/payment-settings/property/${propertyId}/history`, undefined, 'history'),
  get: (propertyId) => get(`/payment-settings/property/${propertyId}`, undefined, 'paymentSettings'),
  create: (propertyId, body) =>
    mutate('post', `/payment-settings/property/${propertyId}`, body, 'paymentSettings'),
  update: (propertyId, body) =>
    mutate('put', `/payment-settings/property/${propertyId}`, body, 'paymentSettings'),
  enable: (propertyId) =>
    mutate('patch', `/payment-settings/property/${propertyId}/enable`, {}, 'paymentSettings'),
  disable: (propertyId) =>
    mutate('patch', `/payment-settings/property/${propertyId}/disable`, {}, 'paymentSettings'),
}

export const expenseApi = {
  list: (params) => getList('/expenses', params, 'expenses'),
  summary: (params) => get('/expenses/summary', params),
  get: (id) => get(`/expenses/${id}`, undefined, 'expense'),
  create: (body) => mutate('post', '/expenses', body, 'expense'),
  update: (id, body) => mutate('put', `/expenses/${id}`, body, 'expense'),
  void: (id, body) => mutate('post', `/expenses/${id}/void`, body, 'expense'),
  breakdown: (params) => get('/expenses/breakdown', params),
  payers: (params) => get('/expenses/payers', params),
  payersUsed: (params) => get('/expenses/payers-used', params),
  addBill: async (id, file) => (await sendFile(`/expenses/${id}/bills`, await compressImage(file))).expense,
  removeBill: (id, billId) => mutate('delete', `/expenses/${id}/bills/${billId}`, undefined, 'expense'),
  salaryPeople: (params) => get('/expenses/salary-people', params),
  salaryInPayroll: (params) => get('/expenses/salary-in-payroll', params, 'payroll'),
  billUrl: (id, billId) => `${apiClient.defaults.baseURL}/expenses/${id}/bills/${billId}`,
}

// Rent paid early (owner and manager), and the resident's own view of it.
export const advanceApi = {
  list: (params) => get('/advances', params),
  summary: (params) => get('/advances/summary', params),
  take: (body, key) => saveMoney(key, 'post', '/advances', body),
  change: (id, body) => mutate('patch', `/advances/${id}`, body),
  giveBack: (id, body, key) => saveMoney(key, 'post', `/advances/${id}/return`, body),
  cancel: (id, body) => mutate('post', `/advances/${id}/cancel`, body),
  mine: () => get('/me/advances'),
}

export const complaintApi = {
  page: async (params) => {
    const { complaints, pages, ...rest } = await get('/complaints/page', params)
    return { ...rest, rows: complaints, more: rest.page < pages }
  },
  message: async (id, { text, photo }) => {
    const form = new FormData()
    form.append('text', text)
    if (photo) form.append('file', await compressImage(photo))
    return sendForm(`/complaints/${id}/messages`, form)
  },
  photoUrl: (id, eventId) => `${apiClient.defaults.baseURL}/complaints/${id}/photos/${eventId}`,
  answer: (id, body) => mutate('post', `/complaints/${id}/answer`, body),
  list: async (params) => {
    const payload = unwrap(await apiClient.get('/complaints', { params }))
    return asArray(payload, 'complaints')
  },
  get: async (id) => {
    const payload = unwrap(await apiClient.get(`/complaints/${id}`))
    return payload.complaint || payload.data?.complaint || payload.data
  },
  create: async (body) => {
    const payload = unwrap(await apiClient.post('/complaints', body))
    return payload.complaint || payload.data?.complaint
  },
  update: async (id, body) => {
    const payload = unwrap(await apiClient.patch(`/complaints/${id}`, body))
    return payload.complaint || payload.data?.complaint
  },
  assignees: async (id) => asArray(unwrap(await apiClient.get(`/complaints/${id}/assignees`)), 'assignees'),
  assign: async (id, body) => {
    const payload = unwrap(await apiClient.post(`/complaints/${id}/assign`, body))
    return payload.complaint || payload.data?.complaint
  },
  changeStatus: async (id, body) => {
    const payload = unwrap(await apiClient.post(`/complaints/${id}/status`, body))
    return payload.complaint || payload.data?.complaint
  },
  remove: (id) => apiClient.delete(`/complaints/${id}`).then(unwrap),
}

export const announcementApi = {
  list: async (params) => {
    const payload = unwrap(await apiClient.get('/announcements', { params }))
    return asArray(payload, 'announcements')
  },
  get: async (id) => {
    const payload = unwrap(await apiClient.get(`/announcements/${id}`))
    return payload.announcement || payload.data?.announcement
  },
  create: async (body) => {
    const payload = unwrap(await apiClient.post('/announcements', body))
    return payload.announcement || payload.data?.announcement
  },
  update: async (id, body) => {
    const payload = unwrap(await apiClient.patch(`/announcements/${id}`, body))
    return payload.announcement || payload.data?.announcement
  },
  publish: async (id, body) => {
    const payload = unwrap(await apiClient.post(`/announcements/${id}/publish`, body || {}))
    return payload.announcement || payload.data?.announcement
  },
  cancel: async (id, body) => {
    const payload = unwrap(await apiClient.post(`/announcements/${id}/cancel`, body || {}))
    return payload.announcement || payload.data?.announcement
  },
  remove: (id) => apiClient.delete(`/announcements/${id}`).then(unwrap),
}

export const managerApi = {
  cards: () => get('/managers/cards'),
  activity: (id) => get(`/managers/${id}/activity`),
  invite: (body) => apiClient.post('/managers/invitations', body).then((r) => r.data.data || r.data),
  getInvitation: (token) =>
    apiClient.get(`/managers/invitations/${token}`).then((r) => r.data.data || r.data),
  activate: (token, body) =>
    apiClient.post(`/managers/invitations/${token}/activate`, body).then((r) => r.data.data || r.data),
  updatePermissions: (managerId, propertyId, body) =>
    apiClient
      .patch(`/managers/${managerId}/properties/${propertyId}/permissions`, body)
      .then((r) => r.data.data || r.data),
  list: () => get('/managers'),
  get: (id) => get(`/managers/${id}`, undefined, 'manager'),
  update: (id, body) => mutate('put', `/managers/${id}`, body, 'manager'),
  setStatus: (id, status) => mutate('patch', `/managers/${id}/status`, { status }, 'manager'),
  assign: (id, body) => mutate('post', `/managers/${id}/properties`, body, 'manager'),
  unassign: (id, propertyId) => apiClient.delete(`/managers/${id}/properties/${propertyId}`).then(unwrap),
  reinvite: (id) => mutate('post', `/managers/${id}/reinvite`, {}),
  resendInvitation: (invitationId) => mutate('post', `/managers/invitations/${invitationId}/resend`, {}),
  cancelInvitation: (invitationId) => apiClient.delete(`/managers/invitations/${invitationId}`).then(unwrap),
}

export const staffApi = {
  list: async (params) => {
    const payload = unwrap(await apiClient.get('/staff', { params }))
    const data = payload.data || payload
    return {
      ...data,
      staff: asArray(data, 'staff'),
    }
  },
  get: async (id) => {
    const payload = unwrap(await apiClient.get(`/staff/${id}`))
    return payload.data || payload
  },
  reinvite: (id) => apiClient.post(`/staff/${id}/reinvite`, {}).then((r) => r.data.data || r.data),
  create: (body) => apiClient.post('/staff', body).then((r) => r.data.data || r.data),
  update: (id, body) => apiClient.patch(`/staff/${id}`, body).then((r) => r.data.data || r.data),
  updateStatus: (id, body) =>
    apiClient.patch(`/staff/${id}/status`, body).then((r) => r.data.data || r.data),
  getInvitation: (token) =>
    apiClient.get(`/staff/invitations/${token}`).then((r) => r.data.data || r.data),
  activate: (body) => apiClient.post('/staff/invitations/activate', body).then((r) => r.data),
}

export const notificationApi = {
  list: async (params) => {
    const payload = unwrap(await apiClient.get('/notifications', { params }))
    return {
      ...payload,
      notifications: asArray(payload, 'notifications'),
      unreadCount: Number(payload.unreadCount ?? payload.data?.unreadCount ?? 0) || 0,
    }
  },
  unreadCount: async () => {
    const payload = unwrap(await apiClient.get('/notifications/unread-count'))
    return Number(payload.unreadCount ?? payload.data?.unreadCount ?? 0) || 0
  },
  get: async (id) => {
    const payload = unwrap(await apiClient.get(`/notifications/${id}`))
    return payload.notification || payload.data?.notification
  },
  markRead: (id) => apiClient.patch(`/notifications/${id}/read`).then(unwrap),
  markAll: () => apiClient.patch('/notifications/read-all').then(unwrap),
  remove: (id) => apiClient.delete(`/notifications/${id}`).then(unwrap),
}

export const dashboardApi = {
  home: (params) => get('/dashboard/home', params),
  overview: async (params) => {
    const payload = unwrap(await apiClient.get('/dashboard/overview', { params }))
    return payload.data || payload
  },
}

export const reportApi = {
  summary: (params) => get('/reports/summary', params),
  occupancy: async (params) => asArray(unwrap(await apiClient.get('/reports/occupancy', { params })).data),
  rent: async (params) => asArray(unwrap(await apiClient.get('/reports/rent', { params })).data),
  payments: async (params) => asArray(unwrap(await apiClient.get('/reports/payments', { params })).data),
  expenses: async (params) => asArray(unwrap(await apiClient.get('/reports/expenses', { params })).data),
  complaints: async (params) => asArray(unwrap(await apiClient.get('/reports/complaints', { params })).data),
  tenants: async (params) => asArray(unwrap(await apiClient.get('/reports/tenants', { params })).data),
  bookings: async (params) => asArray(unwrap(await apiClient.get('/reports/bookings', { params })).data),
}

export const notificationSettingsApi = {
  get: () => get('/notification-settings'),
  update: (body) => mutate('put', '/notification-settings', body),
  test: (body) => mutate('post', '/notification-settings/test', body),
  runNow: () => mutate('post', '/notification-settings/run-now', {}),
  logs: (params) => getList('/notification-settings/logs', { limit: 50, ...params }, 'logs'),
}

export const employeeApi = {
  list: (params) => getList('/employees', params, 'employees'),
  get: (id) => get(`/employees/${id}`, undefined, 'employee'),
  create: (body) => mutate('post', '/employees', body, 'employee'),
  update: (id, body) => mutate('put', `/employees/${id}`, body, 'employee'),
  setStatus: (id, body) => mutate('patch', `/employees/${id}/status`, body, 'employee'),
  photoUrl: (id, version) => `${apiClient.defaults.baseURL}/employees/${id}/photo?v=${encodeURIComponent(version)}`,
  savePhoto: async (id, file) => (await sendFile(`/employees/${id}/photo`, await compressImage(file))).employee,
  documentUrl: (id, docId) => `${apiClient.defaults.baseURL}/employees/${id}/documents/${docId}`,
  addDocument: async (id, kind, file) => (await upload(`/employees/${id}/documents`, kind, await compressImage(file))).employee,
  removeDocument: (id, docId) => mutate('delete', `/employees/${id}/documents/${docId}`, undefined, 'employee'),
}

export const attendanceApi = {
  sheet: (params) => getList('/attendance', params, 'sheet'),
  save: (body) => mutate('put', '/attendance', body),
  month: (params) => getList('/attendance/month', params, 'records'),
  register: (params) => get('/attendance/register', params),
}

export const payrollApi = {
  list: (params) => get('/payroll', params),
  due: (params) => get('/payroll/due', params, 'due'),
  generate: (body) => mutate('post', '/payroll/generate', body),
  get: (id) => get(`/payroll/${id}`, undefined, 'payroll'),
  pay: (id, body) => mutate('post', `/payroll/${id}/pay`, body, 'payroll'),
  advances: (params) => get('/payroll/advances', params),
  adjustments: (params) => getList('/payroll/adjustments', params, 'adjustments'),
  addAdjustment: (body) => mutate('post', '/payroll/adjustments', body, 'adjustment'),
  removeAdjustment: (id) => apiClient.delete(`/payroll/adjustments/${id}`).then(unwrap),
}

export const receiptApi = {
  get: (paymentId) => get(`/receipts/${paymentId}`, undefined, 'receipt'),
}

export const gatewayApi = {
  config: () => get('/gateway/config'),
  createOrder: (rentDueId) => mutate('post', '/gateway/orders', { rentDueId }),
  confirm: (body) => mutate('post', '/gateway/confirm', body),
}

export const financeSettingsApi = {
  get: () => get('/finance-settings', undefined, 'settings'),
  update: (body) => mutate('put', '/finance-settings', body, 'settings'),
}

export const depositApi = {
  list: (params) => getList('/deposits', params, 'deposits'),
  forTenant: (tenantId) => get(`/deposits/tenant/${tenantId}`, undefined, 'deposit'),
  save: (tenantId, body, key) => saveMoney(key, 'put', `/deposits/tenant/${tenantId}`, body, 'deposit'),
  preview: (tenantId, deductions, keepSecurity = false) =>
    get(`/deposits/tenant/${tenantId}/preview`, {
      deductions: JSON.stringify(deductions),
      ...(keepSecurity ? { keepSecurity: 'true' } : {}),
    }),
  settle: (tenantId, body, key) => saveMoney(key, 'post', `/deposits/tenant/${tenantId}/settle`, body, 'deposit'),
  adjustRequests: (params) => getList('/deposits/adjust-requests', params, 'requests'),
  approveAdjust: (id, body = {}) => mutate('post', `/deposits/adjust-requests/${id}/approve`, body),
  declineAdjust: (id, reason) => mutate('post', `/deposits/adjust-requests/${id}/decline`, { reason }, 'request'),
  addProof: (depositId, file) => upload(`/deposits/${depositId}/proof`, 'PROOF', file),
  proofUrl: (depositId) => `${apiClient.defaults.baseURL}/deposits/${depositId}/proof`,
}

// Uploads one file with its kind. The browser sets the multipart boundary itself.
const sendForm = async (url, form) => pickData(unwrap(await apiClient.post(url, form, { headers: { 'Content-Type': undefined }, timeout: 60000 })))

const upload = async (url, kind, file) => {
  const form = new FormData()
  form.append('kind', kind)
  form.append('file', file)
  return sendForm(url, form)
}

const sendFile = (url, file) => {
  const form = new FormData()
  form.append('file', file)
  return sendForm(url, form)
}

// What is in a resident's room: kind is 'IN' (move-in) or 'OUT' (leaving).
const roomListAt = (tenantId, kind) => `/room-lists/${tenantId}/${kind.toLowerCase()}`
export const roomListApi = {
  get: (tenantId) => get(`/room-lists/${tenantId}`),
  save: (tenantId, kind, body) => mutate('put', roomListAt(tenantId, kind), body),
  photo: async (tenantId, kind, itemId, file) => sendFile(`${roomListAt(tenantId, kind)}/items/${itemId}/photo`, await compressImage(file)),
  photoUrl: (tenantId, kind, itemId, version = 0) => `${apiClient.defaults.baseURL}${roomListAt(tenantId, kind)}/items/${itemId}/photo?v=${version}`,
}

// Residents from an Excel or CSV sheet.
export const importApi = {
  template: async (propertyId) => {
    await saveBlob(`/import/${propertyId}/template`, undefined, 'residents.xlsx')
  },
  check: (propertyId, file) => sendFile(`/import/${propertyId}/check`, file),
  add: async (propertyId, rows) => pickData(unwrap(await apiClient.post(`/import/${propertyId}`, { rows }, { timeout: 120000 }))),
}

export const kycApi = {
  get: (tenantId) => get(`/tenants/${tenantId}/kyc`),
  save: (tenantId, body) => mutate('put', `/tenants/${tenantId}/kyc`, body),
  upload: (tenantId, kind, file) => upload(`/tenants/${tenantId}/kyc/documents`, kind, file),
  remove: (tenantId, docId) => apiClient.delete(`/tenants/${tenantId}/kyc/documents/${docId}`).then((r) => pickData(unwrap(r))),
  fileUrl: (tenantId, docId) => `${apiClient.defaults.baseURL}/tenants/${tenantId}/kyc/documents/${docId}/file`,
  review: (tenantId, body) => mutate('post', `/tenants/${tenantId}/kyc/review`, body),
  police: (tenantId, body) => mutate('put', `/tenants/${tenantId}/kyc/police`, body),
  link: (tenantId, body = {}) => mutate('post', `/tenants/${tenantId}/link`, body),
  previewAgreement: (tenantId, terms) => mutate('post', `/tenants/${tenantId}/agreement/preview`, terms ? { terms } : {}),
  createAgreement: (tenantId, terms) => mutate('post', `/tenants/${tenantId}/agreement`, { terms }),
  previewRenewal: (tenantId, months) => mutate('post', `/tenants/${tenantId}/agreement/renewal-preview`, { months }),
  renewAgreement: (tenantId, months) => mutate('post', `/tenants/${tenantId}/agreement/renew`, { months }),
  declineExtension: (tenantId, reason) => mutate('post', `/tenants/${tenantId}/extension/decline`, { reason }),
}

export const documentApi = {
  list: (params) => getList('/documents', params),
  summary: () => get('/documents/summary'),
  get: (id) => get(`/documents/${id}`),
  countersign: (id, body) => mutate('post', `/documents/${id}/countersign`, body),
  signInPerson: (id, body) => mutate('post', `/documents/${id}/sign-in-person`, body),
  cancel: (id, reason) => mutate('post', `/documents/${id}/cancel`, { reason }),
}

export const templateApi = {
  get: (kind) => get(`/document-templates/${kind}`),
  save: (kind, body) => mutate('put', `/document-templates/${kind}`, body),
  reset: (kind) => apiClient.delete(`/document-templates/${kind}`).then((r) => pickData(unwrap(r))),
}

export const foodMenuApi = {
  get: (propertyId) => get(`/food-menu/${propertyId}`),
  save: (propertyId, body) => mutate('put', `/food-menu/${propertyId}`, body),
  count: (propertyId, day) => get(`/food-menu/${propertyId}/count`, { day }),
}

export const enquiryApi = {
  list: (params) => get('/enquiries', params),
  get: (id) => get(`/enquiries/${id}`),
  create: (body) => mutate('post', '/enquiries', body),
  update: (id, body) => mutate('patch', `/enquiries/${id}`, body),
  remove: (id) => mutate('delete', `/enquiries/${id}`),
  referrals: (params) => get('/enquiries/referrals', params),
  applyReferral: (id) => mutate('post', `/enquiries/${id}/referral/apply`, {}),
  payReferral: (id, body) => mutate('post', `/enquiries/${id}/referral/pay`, body),
  addVisit: (id, body) => mutate('post', `/enquiries/${id}/visits`, body),
  updateVisit: (id, visitId, body) => mutate('patch', `/enquiries/${id}/visits/${visitId}`, body),
}

export const listingApi = {
  list: () => get('/listings'),
  save: (propertyId, body) => mutate('put', `/listings/${propertyId}`, body),
}

// Signed-in resident (tenant portal).
export const residentApi = {
  dashboard: () => get('/me/dashboard'),
  tenancy: () => get('/me/tenancy'),
  giveNotice: (body) => mutate('post', '/me/notice', body),
  withdrawNotice: () => mutate('post', '/me/notice/withdraw', {}),
  securityAdjust: () => get('/me/security-adjust'),
  applySecurityAdjust: (body = {}) => mutate('post', '/me/security-adjust', body),
  withdrawSecurityAdjust: (id) => mutate('post', `/me/security-adjust/${id}/withdraw`, {}),
  accountDeletion: () => get('/me/account-deletion'),
  askAccountDeletion: (body) => mutate('post', '/me/account-deletion', body),
  withdrawAccountDeletion: () => apiClient.delete('/me/account-deletion').then((r) => pickData(unwrap(r))),
  foodMenu: () => get('/me/food-menu'),
  meals: () => get('/me/meals'),
  saveMeals: (body) => mutate('put', '/me/meals', body),
  extension: () => get('/me/extension'),
  askExtension: (body) => mutate('post', '/me/extension', body),
  withdrawExtension: () => apiClient.delete('/me/extension').then((r) => pickData(unwrap(r))),
}

export const organizationApi = {
  get: () => get('/auth/organization', undefined, 'organization'),
  save: (body) => mutate('patch', '/auth/organization', body, 'organization'),
}

// The picture a resident chooses for their own account.
export const myPictureApi = {
  info: () => get('/auth/me/photo/info'),
  save: (file) => upload('/auth/me/photo', 'PICTURE', file),
  remove: () => apiClient.delete('/auth/me/photo').then((r) => pickData(unwrap(r))),
  fileUrl: (version) => `${apiClient.defaults.baseURL}/auth/me/photo?v=${encodeURIComponent(version)}`,
}
export const pictureApi = myPictureApi

// Resident form and documents: the same calls for the tenant portal (/me) and for a private link
// (/public/resident/:token).
export const residentDocsApi = (base) => ({
  base,
  profile: () => get(`${base}/profile`),
  save: (body) => mutate('put', `${base}/kyc`, body),
  fileUrl: (docId) => `${apiClient.defaults.baseURL}${base}/kyc/documents/${docId}/file`,
  submit: (body) => mutate('post', `${base}/kyc/submit`, body),
  document: (docId) => get(`${base}/documents/${docId}`),
  sign: (docId, body) => mutate('post', `${base}/documents/${docId}/sign`, body),
  roomLists: () => get(`${base}/room-lists`),
  answerRoomList: (kind, body) => mutate('post', `${base}/room-lists/${kind}/answer`, body),
  roomPhotoUrl: (kind, itemId, version) => `${apiClient.defaults.baseURL}${base}/room-lists/${kind}/items/${itemId}/photo?v=${version}`,
})

export const publicApi = {
  organization: (orgSlug) => get(`/public/stays/${orgSlug}`),
  property: (orgSlug, slug) => get(`/public/stays/${orgSlug}/${slug}`),
  enquire: (orgSlug, slug, body) => mutate('post', `/public/stays/${orgSlug}/${slug}/enquiries`, body),
  reserveInfo: (orgSlug, slug) => get(`/public/stays/${orgSlug}/${slug}/reserve`),
  reserveCheck: (orgSlug, slug, body) => mutate('post', `/public/stays/${orgSlug}/${slug}/reserve/check`, body),
  reserve: (orgSlug, slug, body) => mutate('post', `/public/stays/${orgSlug}/${slug}/reserve`, body),
  reservation: (token) => get(`/public/reservations/${token}`),
  addReservationProof: async (token, file) => upload(`/public/reservations/${token}/proof`, 'PROOF', await compressImage(file)),
}

// The maintenance login: choosing whose screens to look at, and the owner's control over that access.
export const supportApi = {
  viewOptions: () => get('/support/view'),
  view: (userId) => mutate('post', '/support/view', { userId }),
  leaveView: () => apiClient.delete('/support/view').then(unwrap),
  access: () => get('/support/access'),
  setAccess: (id, enabled) => mutate('patch', `/support/access/${id}`, { enabled }),
}

// Online reservation requests, for owner, managers and staff.
export const reservationApi = {
  list: (params) => get('/reservations', params),
  approve: (id, body) => mutate('post', `/reservations/${id}/approve`, body),
  reject: (id, reason) => mutate('post', `/reservations/${id}/reject`, { reason }),
  proofUrl: (id) => `${apiClient.defaults.baseURL}/reservations/${id}/proof`,
}

// Guest passes at the gate (owner, manager, staff).
export const guestPassApi = {
  list: (params) => get('/guest-passes', params),
  createAtGate: (body) => mutate('post', '/guest-passes', body),
  verify: (code) => mutate('post', '/guest-passes/verify', { code }),
  gate: (propertyId) => get(`/guest-passes/gate/${propertyId}`),
  resetGate: (propertyId) => mutate('post', `/guest-passes/gate/${propertyId}/reset`, {}),
  checkIn: (id) => mutate('post', `/guest-passes/${id}/check-in`, {}),
  checkOut: (id) => mutate('post', `/guest-passes/${id}/check-out`, {}),
  cancel: (id) => mutate('post', `/guest-passes/${id}/cancel`, {}),
}

// A signed-in resident's own guests.
export const myGuestApi = {
  list: () => get('/me/guests'),
  invite: (body) => mutate('post', '/me/guests', body),
  decide: (id, body) => mutate('post', `/me/guests/${id}/decision`, body),
  cancel: (id) => mutate('post', `/me/guests/${id}/cancel`, {}),
}

// No sign-in: the gate QR form, the visitor's pass and the resident's approval link.
export const publicGuestApi = {
  gate: (code) => get(`/public/visit/${code}`),
  request: (code, body) => mutate('post', `/public/visit/${code}`, body),
  pass: (token) => get(`/public/pass/${token}`),
  approval: (token) => get(`/public/approve/${token}`),
  decide: (token, body) => mutate('post', `/public/approve/${token}`, body),
}

export const accountDeletionApi = {
  list: () => getList('/account-deletions', undefined, 'requests'),
  approve: (id, body) => mutate('post', `/account-deletions/${id}/approve`, body),
  decline: (id, body) => mutate('post', `/account-deletions/${id}/decline`, body),
}

export const changeLogApi = {
  list: (params = {}) => getList('/change-log', params, 'changes'),
  problems: () => getList('/change-log/problems', undefined, 'problems'),
}
