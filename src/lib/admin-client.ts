// Browser-side helper for the admin API routes: sends the signed-in admin's
// ID token and turns a `{ ok: false, error }` reply into a thrown Error whose
// message is safe to show.
import { auth } from '@/lib/firebase'
import { shownError } from '@/lib/api-errors-fr'

export async function adminApi<T = Record<string, unknown>>(method: 'GET' | 'POST' | 'PATCH' | 'DELETE', path: string, body?: unknown): Promise<T> {
  const token = await auth.currentUser?.getIdToken()
  const res = await fetch(path, {
    method,
    headers: { authorization: `Bearer ${token ?? ''}`, ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  })
  const data = await res.json().catch(() => null) as ({ ok?: boolean; error?: string } & T) | null
  if (!res.ok || !data?.ok) throw Object.assign(new Error(shownError(data?.error || 'That did not work. Please try again.')), { data })
  return data
}
