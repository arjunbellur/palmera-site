// The noon job (vercel.json): one-time events come off Palmera, and the paid
// spots follow their dates. The booking poll runs the same job through the
// day, for events that end after noon. See src/lib/listing-jobs.ts.
//   GET /api/jobs/listings          Authorization: Bearer <CRON_SECRET>
//   GET /api/jobs/listings?dry=1    report what WOULD change, change nothing
import { NextRequest, NextResponse } from 'next/server'
import { adminDb } from '@/lib/firebase-admin'
import { bearerMatches } from '@/lib/notify'
import { runListingJobs } from '@/lib/listing-jobs'

export const dynamic = 'force-dynamic'
export async function GET(req: NextRequest) {
  if (!bearerMatches(req.headers.get('authorization'), process.env.CRON_SECRET)) return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  try {
    return NextResponse.json({ ok: true, ...await runListingJobs(adminDb(), { dry: req.nextUrl.searchParams.get('dry') === '1', now: Date.now() }) })
  } catch (e) { console.error('jobs/listings failed:', e); return NextResponse.json({ ok: false, error: 'job failed' }, { status: 500 }) }
}
