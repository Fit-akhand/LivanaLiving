// What happened to a message after Twilio took it. Asked when the owner opens the message history, for recent
// messages whose end is not known yet; nothing is asked in test mode.
import MessageLog from '../models/MessageLog.js'

export const NOT_DELIVERED = ['UNDELIVERED', 'FAILED']
const STATUS = { accepted: 'QUEUED', scheduled: 'QUEUED', queued: 'QUEUED', sending: 'QUEUED', sent: 'SENT', delivered: 'DELIVERED', read: 'READ', undelivered: 'UNDELIVERED', failed: 'FAILED', canceled: 'FAILED' }

export const refreshDelivery = async (organization, { ask = fetch } = {}) => {
  const sid = process.env.TWILIO_ACCOUNT_SID
  const token = process.env.TWILIO_AUTH_TOKEN
  if (!sid || !token) return 0
  const now = Date.now()
  const rows = await MessageLog.find({
    organization, status: 'SENT', providerId: /^(SM|MM)[0-9a-f]{32}$/i, delivery: { $in: [null, 'QUEUED', 'SENT'] },
    createdAt: { $gte: new Date(now - 3 * 86400000) },
    $or: [{ deliveryCheckedAt: null }, { deliveryCheckedAt: { $lt: new Date(now - 60000) } }],
  }).sort({ createdAt: -1 }).limit(20).select('providerId').lean()

  await Promise.all(rows.map(async (row) => {
    try {
      const response = await ask(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages/${row.providerId}.json`, {
        headers: { Authorization: `Basic ${Buffer.from(`${sid}:${token}`).toString('base64')}` }, signal: AbortSignal.timeout(5000),
      })
      const data = response.ok ? await response.json() : {}
      const delivery = STATUS[data.status] || null
      await MessageLog.updateOne({ _id: row._id }, { $set: { deliveryCheckedAt: new Date(), ...(delivery ? { delivery } : {}), ...(data.error_message ? { error: data.error_message } : {}) } })
    } catch {
      // The history still opens; it is asked again next time.
    }
  }))
  return rows.length
}
