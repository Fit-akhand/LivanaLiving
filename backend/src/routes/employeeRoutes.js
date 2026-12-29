import express from 'express'
import { protect } from '../middlewares/authMiddleware.js'
import { validate, validateParams, validateQuery } from '../middlewares/validateMiddleware.js'
import * as v from '../validators/employeeValidator.js'
import * as c from '../controllers/employeeController.js'
import * as papers from '../services/employeePaperService.js'
import { sendKycFile } from '../services/kycStorage.js'
import { kycUpload } from '../middlewares/kycUpload.js'
import { handle } from '../utils/http.js'

export const employeeRouter = express.Router()
employeeRouter.use(protect)
employeeRouter.get('/', validateQuery(v.employeeListQuerySchema), c.listEmployees)
employeeRouter.post('/', validate(v.createEmployeeSchema), c.createEmployee)
employeeRouter.get('/:id', validateParams(v.idParamSchema), c.getEmployee)
employeeRouter.put('/:id', validateParams(v.idParamSchema), validate(v.updateEmployeeSchema), c.updateEmployee)
employeeRouter.patch('/:id/status', validateParams(v.idParamSchema), validate(v.employeeStatusSchema), c.setEmployeeStatus)

// The photo and documents: private files.
const one = (req) => ({ user: req.user, employeeId: req.params.id, docId: req.params.docId })
employeeRouter.get('/:id/photo', validateParams(v.idParamSchema), handle(async (req, res) => { await sendKycFile(res, await papers.findPhoto(one(req))) }))
employeeRouter.post('/:id/photo', validateParams(v.idParamSchema), kycUpload, handle((req) => papers.savePhoto({ ...one(req), file: req.file }).then((employee) => ({ employee })), { status: 201, message: 'Photo saved.' }))
employeeRouter.post('/:id/documents', validateParams(v.idParamSchema), kycUpload, validate(v.documentKindSchema), handle((req) => papers.addDocument({ ...one(req), kind: req.body.kind, file: req.file }).then((employee) => ({ employee })), { status: 201, message: 'Document saved.' }))
employeeRouter.get('/:id/documents/:docId', validateParams(v.documentParamSchema), handle(async (req, res) => { await sendKycFile(res, await papers.findDocument(one(req))) }))
employeeRouter.delete('/:id/documents/:docId', validateParams(v.documentParamSchema), handle((req) => papers.removeDocument(one(req)).then((employee) => ({ employee })), { message: 'Document removed.' }))

export const attendanceRouter = express.Router()
attendanceRouter.use(protect)
attendanceRouter.get('/', validateQuery(v.attendanceSheetQuerySchema), c.getAttendanceSheet)
attendanceRouter.put('/', validate(v.saveAttendanceSchema), c.saveAttendance)
attendanceRouter.get('/register', validateQuery(v.registerQuerySchema), c.getAttendanceRegister)
attendanceRouter.get('/month', validateQuery(v.monthAttendanceQuerySchema), c.getMonthAttendance)

export const payrollRouter = express.Router()
payrollRouter.use(protect)
payrollRouter.get('/', validateQuery(v.payrollListQuerySchema), c.listPayroll)
payrollRouter.post('/generate', validate(v.generatePayrollSchema), c.generatePayroll)
payrollRouter.get('/advances', validateQuery(v.advanceListQuerySchema), c.listAdvances)
payrollRouter.get('/adjustments', validateQuery(v.adjustmentListQuerySchema), c.listAdjustments)
payrollRouter.post('/adjustments', validate(v.createAdjustmentSchema), c.createAdjustment)
payrollRouter.delete('/adjustments/:id', validateParams(v.idParamSchema), c.deleteAdjustment)
payrollRouter.get('/due', validateQuery(v.dueQuerySchema), c.getPayrollDue)
payrollRouter.get('/:id', validateParams(v.idParamSchema), c.getPayroll)
payrollRouter.post('/:id/pay', validateParams(v.idParamSchema), validate(v.payPayrollSchema), c.payPayroll)
