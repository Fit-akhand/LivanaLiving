// Finds rooms with fewer beds than their capacity and adds the missing beds as AVAILABLE. Local database only.
//
//   node backend/scripts/addMissingBeds.js --dry-run    only list them
//   node backend/scripts/addMissingBeds.js              add the missing beds
import mongoose from 'mongoose'
import { env } from '../src/config/env.js'
import Room from '../src/models/Room.js'
import { assertLocalDatabase } from '../src/setup/livanaSetup.js'
import { fillRoom, roomsMissingBeds } from '../src/services/bedFillService.js'

const dryRun = process.argv.includes('--dry-run')

const main = async () => {
  assertLocalDatabase(env.mongodbUri)
  await mongoose.connect(env.mongodbUri)
  const short = await roomsMissingBeds({})
  if (!short.length) return console.log('Every room has all its beds.')
  let added = 0
  for (const room of short) {
    console.log(`Room ${room.roomNumber}: capacity ${room.capacity}, only ${room.beds} bed${room.beds === 1 ? '' : 's'}`)
    if (!dryRun) added += (await fillRoom(await Room.findById(room._id))).length
  }
  console.log(dryRun ? `\n${short.length} room(s) need beds. Run again without --dry-run to add them.` : `\nAdded ${added} bed(s).`)
}

main().catch((error) => { console.error(error.message); process.exitCode = 1 }).finally(() => mongoose.disconnect())
