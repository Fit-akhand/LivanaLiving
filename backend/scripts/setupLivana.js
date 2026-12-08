// Sets up the owner, the 3 properties, 33 rooms and 66 beds in the LOCAL database.
//
//   npm run setup:livana
//
// It asks for the owner's name, e-mail, mobile number and password (the password is not shown while typing).
// They can be given instead as OWNER_NAME, OWNER_EMAIL, OWNER_PHONE and OWNER_PASSWORD.
//   --dry-run       show what would be created, without touching the database
//   --unconfirmed   run even though the property details have not been confirmed (for trying things out)
import mongoose from 'mongoose'
import { env } from '../src/config/env.js'
import User from '../src/models/User.js'
import { confirmed, PROPERTIES, SHARING } from '../src/setup/livanaProperties.js'
import { assertLocalDatabase, checkOwner, setupLivana } from '../src/setup/livanaSetup.js'
import { askUntil, newPassword, passes, tidyEmail, tidyPhone } from '../src/setup/prompts.js'

const flags = new Set(process.argv.slice(2))

const plan = () => {
  for (const p of PROPERTIES) {
    console.log(`\n${p.name}  (${p.type}) — ${p.address}, ${p.city} ${p.pincode}`)
    console.log(`  ${p.rooms.length} twin rooms, ${p.rooms.length * SHARING.beds.length} beds: ${p.rooms.map((r) => r.roomNumber).join(', ')}`)
  }
  const rooms = PROPERTIES.reduce((n, p) => n + p.rooms.length, 0)
  console.log(`\nTotal: ${PROPERTIES.length} properties, ${rooms} rooms, ${rooms * SHARING.beds.length} beds. No residents, prices or payment details.`)
}

const main = async () => {
  plan()
  if (flags.has('--dry-run')) return
  if (!confirmed && !flags.has('--unconfirmed')) {
    throw new Error('The details in src/setup/livanaProperties.js are not confirmed yet. Check them and set "confirmed" to true (or use --unconfirmed to try it out).')
  }
  assertLocalDatabase(env.mongodbUri)
  await mongoose.connect(env.mongodbUri)

  const owner = {
    name: process.env.OWNER_NAME,
    email: tidyEmail(process.env.OWNER_EMAIL),
    phone: tidyPhone(process.env.OWNER_PHONE),
    password: process.env.OWNER_PASSWORD,
  }
  const current = await User.findOne({ role: 'BUSINESS_OWNER', isDemo: { $ne: true }, isSupport: { $ne: true } }).select('email')
  const typing = Boolean(process.stdin.isTTY)
  if (current) {
    // The owner is already there: nothing about them is asked or changed.
    owner.email ||= current.email
  } else {
    if (typing) {
      console.log('\nNow the owner’s sign-in.')
      if (!passes('name', owner.name)) owner.name = await askUntil('Owner name: ', (v) => passes('name', v), 'Enter at least 2 letters.')
      if (!passes('email', owner.email)) owner.email = await askUntil('Owner e-mail: ', (v) => passes('email', v), 'That does not look like an e-mail address.', tidyEmail)
      if (!passes('phone', owner.phone)) owner.phone = await askUntil('Owner mobile number (10 digits): ', (v) => passes('phone', v), 'Enter a 10 digit mobile number.', tidyPhone)
    }
    const problems = checkOwner(owner, { needPassword: false })
    if (problems.length) throw new Error(`Set these first: ${problems.join(', ')}.`)
    if (!owner.password && typing) owner.password = await newPassword('owner')
  }

  const result = await setupLivana({ owner, properties: PROPERTIES, sharing: SHARING })
  console.log(`\nDone. Owner ${result.ownerCreated ? 'created' : 'already there'}. Added ${result.properties} properties, ${result.rooms} rooms, ${result.beds} beds.`)
  console.log(`Sign in at ${env.frontendUrl}/login with ${owner.email}.`)
  if (result.skipped.length) console.log(`Left as they are (set up before): ${result.skipped.join('; ')}`)
}

main()
  .catch((error) => { console.error(`\n${error.message}`); process.exitCode = 1 })
  .finally(() => mongoose.disconnect())
