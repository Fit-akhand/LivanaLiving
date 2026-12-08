// Stops a phone-app build that would point nowhere.
import { loadEnv } from 'vite'

const url = process.env.VITE_API_URL || loadEnv('app', process.cwd(), 'VITE_').VITE_API_URL || ''
if (!/^https:\/\/.+\/api$/.test(url) || url.includes('.invalid')) {
  console.error(`Set VITE_API_URL in frontend/.env.app to Livana Living's server address, for example https://your-server/api (now: "${url}").`)
  process.exit(1)
}
console.log('Phone app will use', url)
