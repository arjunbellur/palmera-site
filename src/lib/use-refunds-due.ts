'use client'
// Refunds that have not reached the guest, live, for the admin shell: the
// banner on every admin page, the count on the Money tab and the Overview's
// "Needs attention" all read this one hook.
import { useEffect, useMemo, useState } from 'react'
import { subscribeRefundCandidates } from './firestore'
import { refundDue, waitsForPawapay, type RefundDue } from './refunds'
import type { Booking } from './schema'

export interface RefundDueRow { b: Booking; due: RefundDue }

export function useRefundsDue(enabled = true): { rows: RefundDueRow[]; total: number } {
  const [candidates, setCandidates] = useState<Booking[]>([])
  // "In progress" turns into "stuck" with time alone, so re-evaluate now and then.
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!enabled) return
    const unsub = subscribeRefundCandidates(setCandidates)
    const timer = setInterval(() => setNow(Date.now()), 10 * 60_000)
    return () => { unsub(); clearInterval(timer) }
  }, [enabled])
  return useMemo(() => {
    const rows = candidates
      .filter((b) => !waitsForPawapay(b))
      .map((b) => ({ b, due: refundDue(b, now) }))
      .filter((x): x is RefundDueRow => x.due !== null)
      .sort((x, y) => (x.due.since ?? now) - (y.due.since ?? now))
    return { rows, total: rows.reduce((s, x) => s + x.due.total, 0) }
  }, [candidates, now])
}
