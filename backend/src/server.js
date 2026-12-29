import app from './app.js'
import { connectDB } from './config/db.js'
import { env } from './config/env.js'
import { startLocalScheduler } from './jobs/dailyJobs.js'

const isServerless = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME)

if (isServerless) {
  // Warm the connection in the background without crashing the serverless worker; `ensureDB` in app.js
  // awaits completion on each incoming request and returns a clean 503 if the database is unreachable.
  connectDB().catch((error) => {
    console.error('Initial serverless MongoDB warm-up failed:', error.message)
  })
} else {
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

  // The server listens at once; `ensureDB` makes every /api call wait for the connection, and tries again
  // when the first try failed.
  connectDB()
    .then(() => {
      if (process.env.ENABLE_LOCAL_SCHEDULER === 'true') startLocalScheduler()
    })
    .catch((error) => console.error('The database could not be reached yet:', error.message))
}

// Hosts that run the app as a function (Vercel) look for the app as the default export.
export default app
