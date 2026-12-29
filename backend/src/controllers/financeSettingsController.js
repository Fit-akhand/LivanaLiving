import FinanceSettings, { DEFAULT_FINANCE_SETTINGS } from '../models/FinanceSettings.js'
import { recordChange } from '../services/changeLogService.js'

export const getFinanceSettings = async (req, res, next) => {
  try {
    const settings = (await FinanceSettings.findOne({ organization: req.user.organization }).lean()) || { ...DEFAULT_FINANCE_SETTINGS, organization: req.user.organization }
    res.status(200).json({ success: true, data: { settings } })
  } catch (error) {
    next(error)
  }
}

export const updateFinanceSettings = async (req, res, next) => {
  try {
    const set = Object.fromEntries(Object.entries(req.body.lateFee || {}).map(([k, v]) => [`lateFee.${k}`, v]))
    if (req.body.noticePeriodDays !== undefined) set.noticePeriodDays = req.body.noticePeriodDays
    if (req.body.onlinePayerName !== undefined) set.onlinePayerName = req.body.onlinePayerName
    const before = (await FinanceSettings.findOne({ organization: req.user.organization }).select('onlinePayerName').lean())?.onlinePayerName || ''
    const settings = await FinanceSettings.findOneAndUpdate(
      { organization: req.user.organization },
      { $set: set, $setOnInsert: { organization: req.user.organization } },
      { upsert: true, returnDocument: 'after', runValidators: true }
    )
    if (settings.onlinePayerName !== before) {
      await recordChange({ user: req.user, area: 'PAYMENT_DETAILS', action: 'Changed the name for online payments on expenses.', fields: [{ field: 'onlinePayerName', from: before || null, to: settings.onlinePayerName || null }] })
    }
    res.status(200).json({ success: true, message: 'Rent rules saved.', data: { settings } })
  } catch (error) {
    next(error)
  }
}
