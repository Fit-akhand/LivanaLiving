import mongoose from 'mongoose'
import { env } from './env.js'
import { healTenantUserIndex } from './migrations.js'

export const connectDB = async () => {
  const uri = process.env.MONGODB_URI || env.mongodbUri
  if (!uri) {
    throw new Error('Missing required environment variable: MONGODB_URI')
  }

  if (mongoose.connection.readyState === 1) {
    return mongoose.connection
  }

  if (mongoose.connection.readyState === 2) {
    await mongoose.connection.asPromise()
    return mongoose.connection
  }

  try {
    const connection = await mongoose.connect(uri, {
      serverSelectionTimeoutMS: 8000,
    })

    console.log(`MongoDB connected: ${connection.connection.host}`)

    // Runs in the background. Startup must not wait for it: on Vercel the server has to be listening within
    // moments of the database connecting, and a slow repair made the function fail to start.
    healTenantUserIndex().catch((error) => {
      console.error('Could not repair the tenant index:', error.message)
    })

    return connection
  } catch (error) {
    console.error('MongoDB connection failed:', error.message)
    throw error
  }
}

export const ensureDB = async (_req, _res, next) => {
  if (mongoose.connection.readyState === 1) return next()
  try {
    await connectDB()
    return next()
  } catch (error) {
    const unavailable = new Error('Database connection unavailable. Please check MONGODB_URI and network access.')
    unavailable.statusCode = 503
    unavailable.cause = error
    return next(unavailable)
  }
}
