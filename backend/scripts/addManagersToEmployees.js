// Gives every manager who is already there one employee record, linked to their sign-in.
//   Look only (changes nothing):  MONGODB_URI="…" node scripts/addManagersToEmployees.js
//   Do it:                        MONGODB_URI="…" node scripts/addManagersToEmployees.js --apply
// It can be run again safely: a manager who has a record is left as they are.
import mongoose from 'mongoose'
import User from '../src/models/User.js'
import Property from '../src/models/Property.js'
import { applyPlan, planForManager } from '../src/services/managerEmployeeService.js'

if (!process.env.MONGODB_URI) throw new Error('Give the database address in MONGODB_URI.')
const apply = process.argv.includes('--apply')
await mongoose.connect(process.env.MONGODB_URI, { autoIndex: false, autoCreate: false })
console.log(`Database: ${mongoose.connection.db.databaseName} on ${mongoose.connection.host}`)
console.log(apply ? 'Making the changes.' : 'Dry run: nothing is changed.')

const names = new Map((await Property.find().select('name').lean()).map((p) => [String(p._id), p.name]))
const at = (ids) => ids.map((id) => names.get(String(id)) || 'a removed property').join(', ')
const SAY = {
  ADD: (p) => `add as Manager, paid at ${at([p.create.property])}${p.create.worksAt.length ? `, also at ${at(p.create.worksAt)}` : ''}, salary not confirmed`,
  LINK: (p) => `link to the employee "${p.employee.name}" (same phone number)`,
  UPDATE: (p) => `update the properties: ${at([p.employee.property, ...p.set.worksAt])}`,
  NONE: () => 'nothing to do',
}
const count = { ADD: 0, LINK: 0, UPDATE: 0, NONE: 0 }
for (const { _id, name } of await User.find({ role: 'PROPERTY_MANAGER' }).select('name').sort({ name: 1 }).lean()) {
  const plan = await planForManager(_id)
  count[plan.action]++
  console.log(`- ${name}: ${SAY[plan.action](plan)}`)
  if (apply) await applyPlan(plan)
}
console.log(`Add ${count.ADD}, link ${count.LINK}, update ${count.UPDATE}, nothing to do ${count.NONE}.${apply ? ' Done.' : ''}`)
await mongoose.disconnect()
