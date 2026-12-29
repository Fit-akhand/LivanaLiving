import express from 'express'
import multer from 'multer'
import { z } from 'zod'

import { protect } from '../middlewares/authMiddleware.js'
import { HOUR, rateLimit } from '../middlewares/rateLimit.js'
import { validate, validateParams } from '../middlewares/validateMiddleware.js'
import { COLUMNS, ROWS_AT_ONCE, addImported, checkImport, importTemplate } from '../services/importService.js'
import { handle, idParam } from '../utils/http.js'

// Residents from an Excel or CSV sheet.
const router = express.Router()
router.use(protect)
const place = validateParams(idParam('propertyId'))
const limit = rateLimit({ name: 'import', windowMs: HOUR, max: 120, key: (req) => String(req.user?._id || req.ip) })

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 2 * 1024 * 1024, files: 1 } }).single('file')
const sheet = (req, res, next) => upload(req, res, (error) =>
  error ? res.status(400).json({ success: false, message: error.code === 'LIMIT_FILE_SIZE' ? 'The sheet is larger than 2 MB.' : 'The sheet could not be read.' }) : next())

const cells = z.object(Object.fromEntries(COLUMNS.map(([key]) => [key, z.string().max(200).optional().default('')]))).strict()

router.get('/:propertyId/template', place, async (req, res, next) => {
  try {
    const { fileName, buffer } = await importTemplate({ user: req.user, propertyId: req.params.propertyId })
    res.set({ 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': `attachment; filename="${fileName}"`, 'Cache-Control': 'private, no-store' })
    res.send(buffer)
  } catch (error) {
    next(error)
  }
})
router.post('/:propertyId/check', place, limit, sheet, handle((req) => checkImport({ user: req.user, propertyId: req.params.propertyId, file: req.file })))
router.post('/:propertyId', place, limit, validate(z.object({
  rows: z.array(z.object({ line: z.number().int().min(1), cells }).strict()).min(1).max(ROWS_AT_ONCE),
}).strict()), handle((req) => addImported({ user: req.user, propertyId: req.params.propertyId, rows: req.body.rows })))

export default router
