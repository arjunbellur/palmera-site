// Server-only email via Resend. The API key lives in .env.local
// (RESEND_API_KEY) — NEVER in code and never in a client component: anything
// imported by a 'use client' file ships to the browser. Import this only from
// API routes / server code.
import { Resend } from 'resend'

const key = process.env.RESEND_API_KEY

export const resend = key ? new Resend(key) : null

/** Verified domain sender (palmeraexp.com is verified in Resend) —
 *  authenticated SPF/DKIM, lands in inboxes rather than spam. */
export const EMAIL_FROM = 'Palmera <reservations@palmeraexp.com>'

/** Resend's SDK reports API rejections as `{ error }` rather than throwing —
 *  surface them as errors so callers never log a refused send as sent. */
export async function sendEmail(opts: { to: string; subject: string; html: string; headers?: Record<string, string> }) {
  if (!resend) throw new Error('RESEND_API_KEY is not set (.env.local)')
  let res = await resend.emails.send({ from: EMAIL_FROM, ...opts })
  // Too many in the same second: this one was refused, not sent, so wait and
  // try again, spread out. A daily or monthly limit is not retried.
  for (let i = 1; i <= 4 && res.error?.name === 'rate_limit_exceeded'; i++) {
    await new Promise((r) => setTimeout(r, i * 1000 + Math.random() * 1500))
    res = await resend.emails.send({ from: EMAIL_FROM, ...opts })
  }
  if (res.error) throw new Error(`resend: ${res.error.name}: ${res.error.message}`)
  return res
}
