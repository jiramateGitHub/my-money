import { getApps, initializeApp } from 'firebase/app'
import { browserSessionPersistence, getAuth, initializeAuth } from 'firebase/auth'

const env = import.meta.env
// These are public web SDK configuration field names, never administrative credentials.
const fields = [
  ['apiKey', 'VITE_FIREBASE_API_KEY'],
  ['authDomain', 'VITE_FIREBASE_AUTH_DOMAIN'],
  ['projectId', 'VITE_FIREBASE_PROJECT_ID'],
  ['appId', 'VITE_FIREBASE_APP_ID'],
  ['messagingSenderId', 'VITE_FIREBASE_MESSAGING_SENDER_ID'],
  ['storageBucket', 'VITE_FIREBASE_STORAGE_BUCKET'],
] as const
export const ownerUid = String(env.VITE_OWNER_UID ?? '').trim()
export const missingConfig = [...fields.slice(0, 4).map(([, name]) => name).filter(name => !String(env[name] ?? '').trim()), ...(!ownerUid ? ['VITE_OWNER_UID'] : [])]
function setup() {
  if (missingConfig.length) return null
  const options = Object.fromEntries(fields.filter(([, name]) => env[name]).map(([key, name]) => [key, env[name]]))
  const existing = getApps()[0]
  const app = existing ?? initializeApp(options)
  return { app, auth: existing ? getAuth(app) : initializeAuth(app, { persistence: browserSessionPersistence }) }
}
function safeSetup() {
  try { return setup() } catch { return null }
}
export const firebase = safeSetup()
