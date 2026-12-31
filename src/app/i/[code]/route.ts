// The link in an invite a business sent to its clients: notes that it was
// opened, then goes to the page where they can book.
import { NextRequest, NextResponse } from 'next/server'
import { SITE } from '@/lib/email-templates'
import { openInvite } from '@/lib/client-lists'

export const dynamic = 'force-dynamic'
const BOT = /bot|crawl|spider|preview|scan|proxy|facebookexternalhit|whatsapp|slack|curl|wget|python|headless/i
const go = (to: string) => NextResponse.redirect(to, { status: 302, headers: { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex', 'Referrer-Policy': 'no-referrer' } })
async function lead(req: NextRequest, params: Promise<{ code: string }>, head: boolean) {
  try { const ua = req.headers.get('user-agent') || ''; return go(await openInvite((await params).code, head || !ua || BOT.test(ua))) }
  catch (e) { console.error('invite link failed:', e); return go(SITE) }
}
export const GET = (req: NextRequest, { params }: { params: Promise<{ code: string }> }) => lead(req, params, false)
export const HEAD = (req: NextRequest, { params }: { params: Promise<{ code: string }> }) => lead(req, params, true)
