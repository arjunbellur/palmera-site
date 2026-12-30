// Browser side of the activity log: after a save has succeeded, tell the
// server what the record looked like before. The server reads the record
// itself for the "after". Fire-and-forget: a failed log line must never look
// like a failed save.
import { auth } from './firebase'
import type { ActivityKind, Snapshot } from './activity'

export function logActivity(body: { kind: ActivityKind; companyId: string | null | undefined; targetId: string; before: Snapshot | null; title?: string }): void {
  if (!body.companyId) return
  void (async () => {
    try {
      const token = await auth.currentUser?.getIdToken()
      if (!token) return
      const res = await fetch('/api/partner/activity', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify(body) })
      if (!res.ok) console.warn(`activity ${body.kind}: HTTP ${res.status}`)
    } catch (e) { console.warn('activity log failed:', e) }
  })()
}
