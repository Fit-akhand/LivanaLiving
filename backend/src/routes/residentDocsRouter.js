import express from 'express'
import { z } from 'zod'

import { validate } from '../middlewares/validateMiddleware.js'
import { handle, objectId } from '../utils/http.js'
import { findKycDocument, kycView, submitResidentForm, updateKycDetails } from '../services/kycService.js'
import { sendKycFile } from '../services/kycStorage.js'
import { CONSENT_TEXT, getResidentDocument, listResidentDocuments, renderDeclaration, signAsTenant } from '../services/signingService.js'
import { answerRoomList, residentRoomLists, residentRoomPhoto } from '../services/roomListService.js'
import { maskPhone } from '../services/tenantLinkService.js'
import Organization from '../models/Organization.js'
import { ID_TYPES } from '../models/Tenant.js'

const text = (max) => z.string().trim().max(max).optional().nullable()

export const kycDetailsSchema = z.object({
  fatherName: text(100),
  motherName: text(100),
  singleNameOk: z.boolean().optional(),
  dateOfBirth: z.union([z.literal(''), z.null(), z.coerce.date()]).optional(),
  bloodGroup: text(5),
  permanentAddress: text(400),
  city: text(80),
  state: text(80),
  pincode: z.string().trim().regex(/^\d{6}$/, 'Enter a 6-digit PIN code.').optional().or(z.literal('')).nullable(),
  occupation: z.enum(['STUDENT', 'WORKING', 'OTHER']).optional().or(z.literal('')).nullable(),
  institution: text(150),
  institutionAddress: text(300),
  courseOrDesignation: text(100),
  idType: z.enum(ID_TYPES).optional().or(z.literal('')).nullable(),
  idNumber: z.string().trim().max(30).optional(),
  guardianName: text(100),
  guardianPhone: text(20),
  guardianRelation: text(40),
  guardianAddress: text(300),
  vehicleNumber: text(20),
  medicalNotes: text(300),
}).strict()

export const signSchema = z.object({
  signature: z.string().max(200000),
  name: z.string().trim().min(2).max(100),
  consent: z.boolean(),
}).strict()

const clean = (body) => Object.fromEntries(Object.entries(body).map(([k, v]) => [k, v === '' ? null : v]))

// Self-service routes shared by signed-in residents (/api/me) and private links (/api/public/resident/:token).
// `resolveTenant(req)` finds the resident; `verifiedBy` records how they proved who they are.
export const residentDocsRouter = ({ resolveTenant, verifiedBy }) => {
  const router = express.Router({ mergeParams: true })

  const withTenant = (work) => async (req, res) => work(await resolveTenant(req), req, res)
  const context = (req, tenant) => ({ ip: req.ip, userAgent: req.get('user-agent'), verifiedBy, phoneLast4: String(tenant.phone || '').replace(/\D/g, '').slice(-4) || null })

  router.get('/profile', handle(withTenant(async (tenant) => {
    const org = await Organization.findById(tenant.organization).select('name').lean()
    return {
      organizationName: org?.name || '',
      consentText: CONSENT_TEXT,
      tenant: {
        name: tenant.name,
        phoneMasked: maskPhone(tenant.phone),
        email: tenant.email,
        gender: tenant.gender,
        status: tenant.status,
        moveInDate: tenant.moveInDate,
        property: tenant.property ? { name: tenant.property.name, city: tenant.property.city } : null,
      },
      kyc: kycView(tenant),
      declaration: await renderDeclaration(tenant),
      documents: await listResidentDocuments(tenant),
    }
  })))

  router.put('/kyc', validate(kycDetailsSchema), handle(withTenant((tenant, req) => updateKycDetails(tenant, clean(req.body), { byResident: true })), { message: 'Saved.' }))

  // The photo, ID and agreement are kept by the management: a resident can look, not change.
  router.all(['/kyc/documents', '/kyc/documents/:docId'], (req, res) => {
    res.status(403).json({ success: false, message: 'Your photo and ID are added by the management. Ask them if something needs to change.' })
  })

  router.get('/kyc/documents/:docId/file', async (req, res, next) => {
    try {
      objectId.parse(req.params.docId)
      const tenant = await resolveTenant(req)
      await sendKycFile(res, findKycDocument(tenant, req.params.docId))
    } catch (error) {
      next(error)
    }
  })

  router.post('/kyc/submit', validate(signSchema), handle(withTenant((tenant, req) => submitResidentForm(tenant, req.body, context(req, tenant))), { message: 'Your resident form has been submitted.' }))

  // The list of things in the room: look at it, then agree or say what is wrong.
  const kindOf = (req) => z.enum(['IN', 'OUT']).parse(req.params.kind)
  router.get('/room-lists', handle(withTenant(async (tenant) => ({ lists: await residentRoomLists(tenant) }))))
  router.post('/room-lists/:kind/answer', validate(z.object({
    agree: z.boolean(), note: z.string().trim().max(500).optional(), revision: z.number().int().min(1),
  }).strict()), handle(withTenant((tenant, req) => answerRoomList(tenant, kindOf(req), req.body, verifiedBy)), { message: 'Thank you.' }))
  router.get('/room-lists/:kind/items/:itemId/photo', async (req, res, next) => {
    try {
      objectId.parse(req.params.itemId)
      await sendKycFile(res, await residentRoomPhoto(await resolveTenant(req), kindOf(req), req.params.itemId))
    } catch (error) {
      next(error)
    }
  })

  router.get('/documents/:docId', handle(withTenant((tenant, req) => {
    objectId.parse(req.params.docId)
    return getResidentDocument(tenant, req.params.docId)
  })))

  router.post('/documents/:docId/sign', validate(signSchema), handle(withTenant((tenant, req) => {
    objectId.parse(req.params.docId)
    return signAsTenant(tenant, req.params.docId, req.body, context(req, tenant))
  }), { message: 'Signed. Thank you!' }))

  return router
}
