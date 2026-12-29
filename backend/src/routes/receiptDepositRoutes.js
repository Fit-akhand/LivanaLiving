import express from 'express'
import { z } from 'zod'
import { protect } from '../middlewares/authMiddleware.js'
import { validate } from '../middlewares/validateMiddleware.js'
import { kycUpload } from '../middlewares/kycUpload.js'
import { sendKycFile } from '../services/kycStorage.js'
import { getReceipt } from '../services/receiptService.js'
import * as deposits from '../services/depositService.js'
import * as adjustRequests from '../services/securityAdjustService.js'
import { saveKeyOf } from '../services/saveOnce.js'

const id = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid id')
const dateText = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
const send = (res, data, message, status = 200) => res.status(status).json({ success: true, message, data })
const wrap = (fn) => async (req, res, next) => { try { await fn(req, res) } catch (error) { next(error) } }

export const receiptRouter = express.Router()
receiptRouter.get('/:paymentId', protect, wrap(async (req, res) => {
  if (!id.safeParse(req.params.paymentId).success) return res.status(400).json({ success: false, message: 'Invalid payment id.' })
  send(res, { receipt: await getReceipt({ user: req.user, paymentId: req.params.paymentId }) })
}))

const depositBody = z.object({
  // 0 = nothing received yet, all of it is still to come.
  amount: z.number().int().min(0).max(10_000_000),
  agreedAmount: z.number().int().min(1).max(10_000_000).optional(),
  receivedOn: dateText,
  method: z.enum(['CASH', 'UPI', 'BANK_TRANSFER', 'OTHER']).default('CASH'),
  notes: z.string().trim().max(300).optional().nullable(),
}).strict()
const deductions = z.array(z.object({ reason: z.string().trim().min(2).max(200), amount: z.number().int().min(1).max(10_000_000) })).max(20)
const settleBody = z.object({
  deductions: deductions.default([]),
  refundMethod: z.enum(['CASH', 'UPI', 'BANK_TRANSFER', 'OTHER']).optional(),
  settledOn: dateText.optional(),
  keepSecurity: z.boolean().optional().default(false),
}).strict()

const approveAdjustBody = z.object({
  keepSecurity: z.boolean().optional().default(false),
  deductions: deductions.optional().default([]),
  refundMethod: z.enum(['CASH', 'UPI', 'BANK_TRANSFER', 'OTHER']).optional().default('CASH'),
}).strict()

const declineAdjustBody = z.object({
  reason: z.string({ message: 'Enter a reason.' }).trim().min(3, 'Enter a reason (at least 3 characters).').max(300),
}).strict()

export const depositRouter = express.Router()
depositRouter.use(protect)

// Resident security-adjustment requests (declared before /:depositId routes).
depositRouter.get('/adjust-requests', wrap(async (req, res) => {
  send(res, { requests: await adjustRequests.listSecurityAdjustRequests({ user: req.user, propertyId: req.query.propertyId }) })
}))
depositRouter.post('/adjust-requests/:id/approve', validate(approveAdjustBody), wrap(async (req, res) => {
  if (!id.safeParse(req.params.id).success) return res.status(400).json({ success: false, message: 'Invalid request id.' })
  send(res, await adjustRequests.approveSecurityAdjust({ user: req.user, requestId: req.params.id, ...req.body }), 'Security deposit adjusted and settled.')
}))
depositRouter.post('/adjust-requests/:id/decline', validate(declineAdjustBody), wrap(async (req, res) => {
  if (!id.safeParse(req.params.id).success) return res.status(400).json({ success: false, message: 'Invalid request id.' })
  send(res, { request: await adjustRequests.declineSecurityAdjust({ user: req.user, requestId: req.params.id, reason: req.body.reason }) }, 'Request declined.')
}))

depositRouter.get('/', wrap(async (req, res) => send(res, { deposits: await deposits.listDeposits({ user: req.user, propertyId: req.query.propertyId }) })))
depositRouter.get('/tenant/:tenantId', wrap(async (req, res) => send(res, { deposit: await deposits.getTenantDeposit({ user: req.user, tenantId: req.params.tenantId }) })))
depositRouter.put('/tenant/:tenantId', validate(depositBody), wrap(async (req, res) => send(res, { deposit: await deposits.saveDeposit({ user: req.user, key: saveKeyOf(req), tenantId: req.params.tenantId, data: req.body }) }, 'Deposit saved.')))
// A preview changes nothing, so it is a GET.
depositRouter.get('/tenant/:tenantId/preview', wrap(async (req, res) => {
  let raw = []
  try { raw = req.query.deductions ? JSON.parse(String(req.query.deductions)) : [] } catch { /* handled by validation below */ }
  const parsed = deductions.safeParse(raw)
  if (!parsed.success) return res.status(400).json({ success: false, message: 'Invalid deductions.' })
  const keepSecurity = req.query.keepSecurity === 'true' || req.query.keepSecurity === '1'
  send(res, await deposits.previewSettlement({ user: req.user, tenantId: req.params.tenantId, deductions: parsed.data, keepSecurity }))
}))
depositRouter.post('/tenant/:tenantId/settle', validate(settleBody), wrap(async (req, res) => send(res, { deposit: await deposits.settleDeposit({ user: req.user, key: saveKeyOf(req), tenantId: req.params.tenantId, ...req.body }) }, 'Deposit settled.')))

// Security deposit payment proof photo (used by Add Resident and the Deposit tab).
depositRouter.post('/:depositId/proof', kycUpload, wrap(async (req, res) => {
  if (!id.safeParse(req.params.depositId).success) return res.status(400).json({ success: false, message: 'Invalid deposit id.' })
  send(res, await deposits.saveDepositProof({ user: req.user, depositId: req.params.depositId, file: req.file }), 'Security proof uploaded.', 201)
}))
depositRouter.get('/:depositId/proof', wrap(async (req, res) => {
  if (!id.safeParse(req.params.depositId).success) return res.status(400).json({ success: false, message: 'Invalid deposit id.' })
  await sendKycFile(res, await deposits.findDepositProof({ user: req.user, depositId: req.params.depositId }))
}))
