'use client'
// The signed-in partner's amendments, through /api/partner/amendments.
import { auth } from '@/lib/firebase'
import type { Amendment } from '@/lib/amendment-shape'

async function call<T>(body?: unknown): Promise<T> {
  const token = await auth.currentUser?.getIdToken()
  const res = await fetch('/api/partner/amendments', { method: body ? 'POST' : 'GET', cache: 'no-store', headers: { authorization: `Bearer ${token ?? ''}`, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined })
  const data = await res.json().catch(() => null) as ({ ok?: boolean } & T) | null
  if (!res.ok || !data?.ok) throw new Error('amendments failed')
  return data
}
export const loadAmendments = async () => (await call<{ amendments: Amendment[] }>()).amendments
export const signAmendmentAs = async (body: { id: string; versionId: string | null; typedSignature: string; signatoryRole: string; accepted: boolean; locale: string }) => (await call<{ amendment: Amendment }>(body)).amendment
