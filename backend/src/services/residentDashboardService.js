// The resident's home screen: their own stay, money, agreement, today's food and whom to call.
import Allocation from '../models/Allocation.js'
import Complaint from '../models/Complaint.js'
import Deposit from '../models/Deposit.js'
import FinanceSettings from '../models/FinanceSettings.js'
import Organization from '../models/Organization.js'
import Payment from '../models/Payment.js'
import PropertyManagerAssignment from '../models/PropertyManagerAssignment.js'
import RentDue from '../models/RentDue.js'
import RentPlan from '../models/RentPlan.js'
import SignedDocument from '../models/SignedDocument.js'
import '../models/Bed.js'
import '../models/Room.js'
import Property from '../models/Property.js'
import '../models/User.js'
import { todayInIndia } from '../utils/passRules.js'
import { effectiveOffer } from '../utils/pricing.js'
import { tenantForUser } from './access.js'
import { getAnnouncements } from './announcementService.js'
import { getMenuForResident } from './foodMenuService.js'
import { agreedDepositOf } from './agreedDeposit.js'

const UNPAID = ['PENDING', 'PARTIAL', 'OVERDUE']

// Whom a resident rings: the property's manager, otherwise the business.
// Every active manager of the property, so the resident can choose; with none, the business itself.
const contactsFor = async (organization, property) => {
  const assignments = await PropertyManagerAssignment.find({ property, status: 'ACTIVE' }).sort({ createdAt: 1 }).populate('manager', 'name phone status').lean()
  const managers = assignments
    .filter((a) => a.manager?.phone && a.manager.status === 'ACTIVE')
    .map((a) => ({ name: a.manager.name, phone: a.manager.phone, role: 'Property manager' }))
  if (managers.length) return managers
  const business = await Organization.findById(organization).select('name phone owner').populate('owner', 'name phone').lean()
  const phone = business?.phone || business?.owner?.phone
  return phone ? [{ name: business.phone ? business.name : business.owner.name, phone, role: 'Management' }] : []
}

export const getResidentDashboard = async (user) => {
  const tenant = await tenantForUser(user)
  const property = tenant.property?._id || tenant.property
  const mine = { organization: tenant.organization, tenant: tenant._id }

  const [allocation, plan, dues, payments, deposit, documents, settings, complaints, menu, announcements, contacts] = await Promise.all([
    Allocation.findOne({ tenant: tenant._id, status: 'ACTIVE' }).populate('room', 'roomNumber type floor offer').populate('bed', 'bedNumber').lean(),
    RentPlan.findOne({ ...mine, status: 'ACTIVE' }).select('monthlyRent dueDay').lean(),
    RentDue.find({ ...mine, status: { $in: UNPAID } }).sort({ dueDate: 1 }).lean(),
    Payment.find(mine).sort({ paymentDate: -1, createdAt: -1 }).limit(12).populate('rentDue', 'billingMonth').lean(),
    Deposit.findOne({ tenant: tenant._id }).select('amount agreedAmount status').lean(),
    SignedDocument.find({ ...mine, kind: 'AGREEMENT', status: { $ne: 'CANCELLED' } }).sort({ createdAt: -1 }).select('status').lean(),
    FinanceSettings.findOne({ organization: tenant.organization }).select('noticePeriodDays').lean(),
    Complaint.countDocuments({ ...mine, status: { $nin: ['RESOLVED', 'CLOSED', 'CANCELLED'] } }),
    getMenuForResident(user),
    getAnnouncements({ user, query: {} }),
    contactsFor(tenant.organization, property),
  ])

  const today = todayInIndia()
  const offer = effectiveOffer(await Property.findById(property).select('offer').lean(), allocation?.room)
  const open = dues
    .map((d) => ({ _id: d._id, billingMonth: d.billingMonth, dueDate: d.dueDate, amount: d.amount - d.paidAmount, lateFee: d.lateFee || 0, overdue: d.status === 'OVERDUE' || todayInIndia(d.dueDate) < today }))
    .filter((d) => d.amount > 0)
  const agreedDeposit = await agreedDepositOf(tenant._id, deposit)
  const verified = payments.find((p) => p.status === 'VERIFIED')
  const entry = (p) => ({ _id: p._id, amount: p.amount, method: p.method, status: p.status, date: p.paymentDate, billingMonth: p.rentDue?.billingMonth || null })
  const signed = documents.find((d) => d.status === 'COMPLETED') || documents[0]

  return {
    today,
    name: tenant.name,
    property: tenant.property?.name || null,
    status: tenant.status,
    stay: allocation ? { roomNumber: allocation.room?.roomNumber, bedNumber: allocation.bed?.bedNumber, type: allocation.room?.type, floor: allocation.room?.floor, since: allocation.startDate } : null,
    agreement: {
      state: !signed ? 'NONE' : signed.status === 'COMPLETED' ? 'ACTIVE' : signed.status === 'TENANT_SIGNED' ? 'AWAITING_MANAGEMENT' : signed.status === 'SENT' ? 'TO_SIGN' : 'NONE',
      start: tenant.moveInDate,
      end: tenant.agreementEndDate,
      lockInMonths: tenant.lockInMonths,
      noticePeriodDays: settings?.noticePeriodDays ?? 30,
    },
    rent: plan ? { monthly: plan.monthlyRent, dueDay: plan.dueDay } : null,
    // The listed price, deposit and facilities of the resident's room. Their own rent is in `rent`.
    offer: { monthlyPrice: offer.monthlyPrice, deposit: offer.deposit, facilities: offer.facilities },
    agreedDeposit,
    dues: { total: open.reduce((sum, d) => sum + d.amount, 0), count: open.length, items: open.slice(0, 6) },
    nextDue: open[0] || null,
    lastPayment: verified ? entry(verified) : null,
    payments: payments.slice(0, 5).map(entry),
    deposit: deposit || agreedDeposit ? { received: deposit?.amount || 0, agreed: agreedDeposit || deposit?.amount || 0, settled: deposit?.status === 'SETTLED' } : null,
    openComplaints: complaints,
    food: {
      today: menu.today,
      meals: (menu.meals || []).map((meal) => ({ meal, time: menu.timings?.[meal] || '', items: (menu.entries || []).find((e) => e.day === menu.today && e.meal === meal)?.items || '' })),
    },
    announcements: announcements.filter((a) => a.status === 'PUBLISHED').slice(0, 3).map((a) => ({ _id: a._id, title: a.title, message: a.message, type: a.type, date: a.publishedAt || a.createdAt })),
    contacts,
    contact: contacts[0] || null,
  }
}
