// Reads only: counts the records that would stop the new "only one" indexes from being made.
// Run it before going live:  MONGODB_URI="…" node scripts/checkBeforeIndexes.js
import mongoose from 'mongoose'

if (!process.env.MONGODB_URI) throw new Error('Give the database address in MONGODB_URI.')
await mongoose.connect(process.env.MONGODB_URI, { autoIndex: false, autoCreate: false })
const { db } = mongoose.connection
console.log(`Database: ${db.databaseName} on ${mongoose.connection.host}`)

const twice = async (label, collection, match, key) => {
  const [row] = await db.collection(collection).aggregate([{ $match: match }, { $group: { _id: key, n: { $sum: 1 } } }, { $match: { n: { $gt: 1 } } }, { $count: 'n' }]).toArray()
  console.log(`${label}: ${row?.n || 0}`)
}
await twice('Beds with more than one active stay', 'allocations', { status: 'ACTIVE' }, '$bed')
await twice('Residents with more than one active stay', 'allocations', { status: 'ACTIVE' }, '$tenant')
await twice('Form keys saved twice', 'savedrequests', {}, { o: '$organization', k: '$key' })
await twice('Accounts with two open deletion requests', 'accountdeletions', { status: 'WAITING' }, '$user')
await twice('Sign-ins with two employee records', 'employees', { user: { $type: 'objectId' } }, '$user')
await mongoose.disconnect()
