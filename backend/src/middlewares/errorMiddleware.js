import { recordProblem } from '../services/problemService.js'

export const notFoundHandler = (req, res) => {
  res.status(404).json({
    success: false,
    message: 'Resource not found.',
  })
}

// Two people saved the same thing at the same moment; the database kept the first one.
const DUPLICATES = {
  one_active_stay_per_bed: 'This bed was just given to someone else. Choose another bed.',
  one_active_stay_per_resident: 'This resident already has a bed.',
  one_open_booking_per_bed: 'This bed was just booked for someone else. Choose another bed.',
}

const duplicateMessage = (err) =>
  DUPLICATES[Object.keys(DUPLICATES).find((name) => String(err.message).includes(name))] ||
  'This was already saved. Reload the page and check it.'

export const errorHandler = async (err, req, res, next) => {
  if (res.headersSent) {
    return next(err)
  }

  if (err.name === 'CastError') {
    return res.status(400).json({
      success: false,
      message: 'Invalid resource ID.',
    })
  }

  if (err.code === 11000) {
    return res.status(409).json({ success: false, message: duplicateMessage(err) })
  }

  // Express gives its own errors (a body that is too large or not JSON) a `status`.
  const statusCode = err.statusCode || err.status || 500
  if (statusCode < 500) {
    return res.status(statusCode).json({ success: false, message: err.message || 'This request could not be completed.' })
  }

  const code = await recordProblem(req, err)
  // A message written for people (for example "Online payment is not available.") is kept, with the code.
  const text = statusCode !== 500 && err.statusCode && !err.hideMessage ? err.message : 'Something went wrong.'
  return res.status(statusCode).json({ success: false, message: `${text} Code ${code}.`, code })
}
