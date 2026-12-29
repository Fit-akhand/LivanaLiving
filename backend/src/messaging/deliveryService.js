import MessageLog from '../models/MessageLog.js'
import Organization from '../models/Organization.js'
import User from '../models/User.js'
import NotificationSettings, { DEFAULT_SETTINGS } from '../models/NotificationSettings.js'
import { CHANNELS, sendOnChannel } from './messenger.js'
import { TEMPLATES, TYPE_GROUP } from './templates.js'
import { whatsappTemplate } from './whatsappTemplates.js'

export const getSettings = async (organization) =>
  (await NotificationSettings.findOne({ organization }).lean()) || { ...DEFAULT_SETTINGS, organization }

const channelEnabled = (settings, channel) => Boolean(settings.channels?.[channel.toLowerCase()])

const typeEnabled = (settings, type) => {
  const group = TYPE_GROUP[type]
  if (group === 'always') return true
  if (group === 'rent') return settings.rent?.enabled !== false
  if (group === 'digest') return settings.digest !== false
  if (group === 'agreements') return settings.agreements !== false
  return settings.events?.[group] !== false
}

// Sends one message (WhatsApp / SMS / e-mail, whichever the organisation switched on) to one person.
// `to` is { phone, email }. `dedupeKey` makes a repeat call for the same event a no-op.
// Failures are logged, never thrown, so a messaging problem cannot break the action that triggered it.
// `redact` lists private values (such as one-time links) that are sent but kept out of the message log.
export const deliver = async ({ organization, property = null, tenant = null, user = null, type, vars = {}, to, dedupeKey = null, force = [], redact = [], byHand = false }) => {
  const results = []
  try {
    // Nothing is ever sent for a demo organisation.
    const owner = await Organization.findById(organization).select('owner').lean()
    if (
      (await User.exists({ organization, isDemo: true })) ||
      (owner?.owner && (await User.exists({ _id: owner.owner, isDemo: true })))
    ) {
      return results
    }

    const settings = await getSettings(organization)
    // Switching the automatic ones off does not stop a person sending one by hand.
    if (!byHand && !typeEnabled(settings, type)) return results

    const channels = CHANNELS.filter((c) => force.includes(c) || channelEnabled(settings, c))
    for (const channel of channels) {
      const key = dedupeKey ? `${dedupeKey}:${channel}` : null
      if (key && (await MessageLog.exists({ dedupeKey: key }))) continue

      const { title, body } = TEMPLATES[type]({ ...vars, channel })
      const address = channel === 'EMAIL' ? to?.email : to?.phone
      const template = channel === 'WHATSAPP' ? whatsappTemplate({ type, vars: { ...vars, channel }, settings }) : null
      // The log shows what the person receives: the template's wording when one is used.
      const text = template?.text || body
      const result = await sendOnChannel({ channel, to: address, subject: title, body: text, template, freeText: type === 'TEST' })

      try {
        await MessageLog.create({
          organization, property, tenant, user, type, channel,
          to: result.to || address || null, body: redact.reduce((clean, secret) => (secret ? clean.split(secret).join('(private link)') : clean), text),
          status: result.status, providerId: result.providerId || null, error: result.error || null,
          dedupeKey: result.retry ? null : key,
        })
      } catch (logError) {
        if (logError.code !== 11000) throw logError // 11000 = a parallel run already logged this message
      }
      results.push({ channel, ...result })
    }
  } catch (error) {
    console.error(`[messaging] delivery of ${type} failed:`, error.message)
  }
  return results
}

export const deliverMany = (recipients, base) =>
  Promise.all(recipients.map((r) => deliver({ ...base, ...r, vars: { ...base.vars, ...r.vars } })))
