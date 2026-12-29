// Salary money seen from both sides, Payroll and Expenses, so nobody is paid twice:
//   earned = advances taken back + paid straight in Expenses + paid through Payroll.
import Attendance from '../models/Attendance.js'
import Employee from '../models/Employee.js'
import Expense from '../models/Expense.js'
import Payroll from '../models/Payroll.js'
import PayrollAdjustment from '../models/PayrollAdjustment.js'
import { calculatePayroll } from './payrollCalculator.js'

const sum = (rows, key) => rows.reduce((t, r) => t + r[key], 0)

// One person's salary for one month, from everything saved so far.
export const figuresFor = async (employee, month) => {
  const [records, adjustments, advances, direct] = await Promise.all([
    Attendance.find({ employee: employee._id, date: { $gte: `${month}-01`, $lte: `${month}-31` } }).lean(),
    PayrollAdjustment.find({ employee: employee._id, month, type: { $in: ['BONUS', 'DEDUCTION'] }, status: 'OPEN' }).lean(),
    PayrollAdjustment.find({ employee: employee._id, type: 'ADVANCE', status: 'OPEN', month: { $lte: month } }).lean(),
    Expense.find({ 'salaryOf.employee': employee._id, 'salaryOf.month': month, 'salaryOf.source': 'DIRECT', status: 'ACTIVE' }).select('amount').lean(),
  ])
  return calculatePayroll({ employee, month, records, adjustments, advanceBalance: sum(advances, 'amount') - sum(advances, 'recoveredAmount'), alreadyPaid: sum(direct, 'amount') })
}

// Salaries worked out but not paid yet follow every new or removed advance, bonus, deduction and salary entry.
export const refreshDrafts = async (employeeId, fromMonth) => {
  const drafts = await Payroll.find({ employee: employeeId, status: 'DRAFT', month: { $gte: fromMonth } })
  if (!drafts.length) return
  const employee = await Employee.findById(employeeId).lean()
  if (!employee || employee.salary == null) return
  for (const draft of drafts) {
    Object.assign(draft, await figuresFor(employee, draft.month))
    await draft.save()
  }
}

// What is still to pay to people who left: the amount written that day, less the salaries saved since.
// A cancelled entry no longer counts, so its money is owed again.
export const stillOwed = async (employees) => {
  const left = employees.filter((e) => e.status === 'LEFT' && e.owedAtLeaving > 0)
  if (!left.length) return new Map()
  const paid = await Expense.find({ 'salaryOf.employee': { $in: left.map((e) => e._id) }, 'salaryOf.source': { $ne: 'ADVANCE' }, status: 'ACTIVE' }).select('amount salaryOf.employee createdAt').lean()
  return new Map(left.map((e) => [
    String(e._id),
    Math.max(0, e.owedAtLeaving - sum(paid.filter((p) => String(p.salaryOf.employee) === String(e._id) && p.createdAt >= e.leftMarkedAt), 'amount')),
  ]))
}

// The expense of a paid salary was cancelled: the salary waits to be paid again, and the advances, bonuses
// and deductions it used are open again.
export const reopenPayroll = async (expenseId) => {
  const payroll = await Payroll.findOne({ expense: expenseId, status: 'PAID' })
  if (!payroll) return null
  let back = payroll.advanceRecovered
  const advances = await PayrollAdjustment.find({ employee: payroll.employee, type: 'ADVANCE', recoveredAmount: { $gt: 0 }, month: { $lte: payroll.month } }).sort({ date: -1 })
  for (const advance of advances) {
    if (back <= 0) break
    const give = Math.min(back, advance.recoveredAmount)
    advance.recoveredAmount -= give
    advance.status = 'OPEN'
    await advance.save()
    back -= give
  }
  await PayrollAdjustment.updateMany({ employee: payroll.employee, month: payroll.month, type: { $in: ['BONUS', 'DEDUCTION'] }, status: 'APPLIED' }, { $set: { status: 'OPEN' } })
  Object.assign(payroll, { status: 'DRAFT', paidOn: null, paymentMethod: null, reference: null, expense: null, paidBy: null })
  await payroll.save()
  await refreshDrafts(payroll.employee, payroll.month)
  return payroll
}
