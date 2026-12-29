// Makes the admin sign-in for the page /admin (On, View only, Paused). Above the owner, who cannot see it.
//   MONGODB_URI="…" node scripts/createPlatformAdmin.js
// It asks for everything, also the password, which is not shown and is never taken from a setting or a file.
// Run it again with the same e-mail to set a new password.
import mongoose from 'mongoose'
import { ask, askUntil, newPassword, passes, tidyEmail, tidyPhone } from '../src/setup/prompts.js'
import { savePlatformAdmin } from '../src/setup/platformAdmin.js'

const main = async () => {
  if (!process.env.MONGODB_URI) throw new Error('Give the database address in MONGODB_URI.')
  if (!process.stdin.isTTY) throw new Error('Run this yourself in a terminal: it asks for the password.')
  await mongoose.connect(process.env.MONGODB_URI, { autoIndex: false, autoCreate: false })
  console.log(`Database: ${mongoose.connection.db.databaseName} on ${mongoose.connection.host}`)
  if ((await ask('Is this the right database? Type yes: ')).toLowerCase() !== 'yes') return console.log('Nothing was changed.')
  const name = await askUntil('Your name: ', (v) => passes('name', v), 'Enter at least 2 letters.')
  const email = await askUntil('Your e-mail: ', (v) => passes('email', v), 'That does not look like an e-mail address.', tidyEmail)
  const phone = await askUntil('Your mobile number (10 digits): ', (v) => passes('phone', v), 'Enter a 10 digit mobile number.', tidyPhone)
  const { created } = await savePlatformAdmin({ name, email, phone, password: await newPassword('admin') })
  console.log(`\n${created ? 'Created' : 'New password saved'}. Sign in on the usual page; it opens /admin.`)
}

main()
  .catch((error) => { console.error(`\n${error.message}`); process.exitCode = 1 })
  .finally(() => mongoose.disconnect())
