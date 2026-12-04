// Server-side Firebase Admin (API routes only — never import from client
// code). Credentials, in priority order:
//   - FIREBASE_SERVICE_ACCOUNT_B64: the service-account JSON base64-encoded
//     (preferred on Vercel — a single unbreakable token that survives any
//     copy/paste), or
//   - FIREBASE_SERVICE_ACCOUNT: the raw JSON as an env string, or
//   - GOOGLE_APPLICATION_CREDENTIALS: a file path (local dev, same var the
//     admin scripts use).
import { initializeApp, applicationDefault, cert, getApps } from 'firebase-admin/app'
import { getFirestore } from 'firebase-admin/firestore'
import { getStorage } from 'firebase-admin/storage'

export function adminDb() {
  if (getApps().length === 0) {
    const b64 = process.env.FIREBASE_SERVICE_ACCOUNT_B64
    const raw = b64 ? Buffer.from(b64, 'base64').toString('utf8') : process.env.FIREBASE_SERVICE_ACCOUNT
    initializeApp(raw ? { credential: cert(JSON.parse(raw)) } : { credential: applicationDefault() })
  }
  return getFirestore()
}

/** The project's Storage bucket, for server-side uploads (the partner intake
 *  form and the AI connector's photo import). Admin SDK: bypasses the rules. */
export function adminBucket() {
  adminDb()
  const name = process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET
  if (!name) throw new Error('NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET is not set')
  return getStorage().bucket(name)
}
