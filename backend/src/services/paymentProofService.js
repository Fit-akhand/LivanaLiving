// The optional photo a resident attaches to a payment they report. It helps whoever checks the bank; it never
// marks anything as paid.
import Payment from '../models/Payment.js'
import Tenant from '../models/Tenant.js'
import { isPhoto } from '../utils/photoCheck.js'
import { createError } from './access.js'
import { deleteKycFile, saveKycFile } from './kycStorage.js'
import { getPaymentById } from './paymentService.js'

const ownPayment = async (user, paymentId) => {
  const tenant = await Tenant.findOne({ user: user._id, organization: user.organization }).select('_id')
  const payment = tenant && (await Payment.findOne({ _id: paymentId, organization: user.organization, tenant: tenant._id }).select('+proof'))
  if (!payment) throw createError('Payment not found.', 404)
  return payment
}

export const addPaymentProof = async ({ user, paymentId, file }) => {
  if (user.role !== 'TENANT') throw createError('Only the resident who paid can add the photo.', 403)
  const payment = await ownPayment(user, paymentId)
  // Once decided, what was looked at stays as it was.
  if (payment.status !== 'PENDING') throw createError('This payment has already been checked.', 409)
  if (!file) throw createError('Choose a photo.', 400)
  if (!isPhoto(file.buffer, file.mimetype)) throw createError('Upload a JPG, PNG or WEBP photo.', 400)

  const saved = await saveKycFile({ organization: user.organization, tenantId: payment.tenant, buffer: file.buffer, mimeType: file.mimetype })
  const old = payment.proof?.storage ? payment.proof.toObject() : null
  const updated = await Payment.updateOne(
    { _id: payment._id, status: 'PENDING' },
    { $set: { proof: { ...saved, mimeType: file.mimetype, uploadedAt: new Date() }, hasProof: true } }
  )
  if (!updated.matchedCount) {
    await deleteKycFile(saved)
    throw createError('This payment has already been checked.', 409)
  }
  if (old) await deleteKycFile(old)
  return { hasProof: true }
}

// The resident who paid, or staff who may see this property's payments.
export const findPaymentProof = async ({ user, paymentId }) => {
  let payment
  if (user.role === 'TENANT') payment = await ownPayment(user, paymentId)
  else {
    await getPaymentById({ user, paymentId })
    payment = await Payment.findOne({ _id: paymentId, organization: user.organization }).select('+proof')
  }
  if (!payment?.proof?.storage) throw createError('No photo was added to this payment.', 404)
  return payment.proof
}
