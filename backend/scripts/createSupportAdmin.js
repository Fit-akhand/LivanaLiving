// Creates the maintenance (admin) login in the LOCAL database: for whoever looks after the app. The owner can
// see it, see what it did, and switch it off (Organization page).
//
//   npm run admin:create                the real local database
//   npm run admin:create:demo           the demo database
//
// It asks for a name, e-mail, mobile number and password. Running it again for the same e-mail sets a new
// password. SUPPORT_NAME, SUPPORT_EMAIL, SUPPORT_PHONE and SUPPORT_PASSWORD can be given instead.
import mongoose from 'mongoose'
import { env } from '../src/config/env.js'
import { assertLocalDatabase } from '../src/setup/livanaSetup.js'
import { askUntil, newPassword, passes, tidyEmail, tidyPhone } from '../src/setup/prompts.js'
import { saveSupportAccount } from '../src/setup/supportAccount.js'

const main = async () => {
  assertLocalDatabase(env.mongodbUri)
  await mongoose.connect(env.mongodbUri)
  const account = {
    name: process.env.SUPPORT_NAME,
    email: tidyEmail(process.env.SUPPORT_EMAIL),
    phone: tidyPhone(process.env.SUPPORT_PHONE),
    password: process.env.SUPPORT_PASSWORD,
  }
  if (process.stdin.isTTY) {
    console.log('Maintenance (admin) login. Use your own details, not the owner’s.')
    if (!passes('name', account.name)) account.name = await askUntil('Your name: ', (v) => passes('name', v), 'Enter at least 2 letters.')
    if (!passes('email', account.email)) account.email = await askUntil('Your e-mail: ', (v) => passes('email', v), 'That does not look like an e-mail address.', tidyEmail)
    if (!passes('phone', account.phone)) account.phone = await askUntil('Your mobile number (10 digits): ', (v) => passes('phone', v), 'Enter a 10 digit mobile number.', tidyPhone)
    if (!account.password) account.password = await newPassword('admin')
  }
  if (!passes('name', account.name) || !passes('email', account.email) || !passes('phone', account.phone) || String(account.password || '').length < 10) {
    throw new Error('Give SUPPORT_NAME, SUPPORT_EMAIL, SUPPORT_PHONE and a SUPPORT_PASSWORD of 10 characters or more.')
  }
  const { created } = await saveSupportAccount(account)
  console.log(`\n${created ? 'Created' : 'Updated'}. Sign in at ${env.frontendUrl}/login with ${account.email}.`)
}

main()
  .catch((error) => { console.error(`\n${error.message}`); process.exitCode = 1 })
  .finally(() => mongoose.disconnect())
