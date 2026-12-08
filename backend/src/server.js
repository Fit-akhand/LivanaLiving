import app from './app.js'
import { connectDB } from './config/db.js'
import { env } from './config/env.js'
import { startLocalScheduler } from './jobs/dailyJobs.js'

const startServer = async () => {
  await connectDB()

  if (process.env.ENABLE_LOCAL_SCHEDULER === 'true') startLocalScheduler()

  // Express 5 reports a port that cannot be opened here, so success must not be assumed.
  app.listen(env.port, (error) => {
    if (error) {
      console.error(
        error.code === 'EADDRINUSE'
          ? `Port ${env.port} is already in use. Another copy of the API is running: stop it, then start this one.`
          : error.message
      )
      process.exit(1)
    }
    console.log(
      `Livana Living API running on port ${env.port}`
    )
  })
}

startServer().catch((error) => {
  console.error(error.message)
  process.exit(1)
})

// Hosts that run the app as a function (Vercel) look for the app as the default export.
export default app
