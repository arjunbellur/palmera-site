// Partner intake form, the partner's side. No login: the token in the path
// is the key and opens only this one form (see src/lib/partner-intake.ts).
//
//   GET  /api/intake/<token>                      → the form as saved so far
//   POST /api/intake/<token> { answers, lang?, submit?, removePhoto? } → save
import { NextRequest, NextResponse } from 'next/server'
import { IntakeError, readIntake, saveIntake } from '@/lib/partner-intake'
import { sendEmail } from '@/lib/email'
import { ADMIN_EMAILS } from '@/lib/admin'
import { esc, shell, button, SITE } from '@/lib/email-templates'

export const dynamic = 'force-dynamic'

const fail = (e: unknown, what: string) => {
  if (e instanceof IntakeError) return NextResponse.json({ ok: false, error: e.message }, { status: e.status })
  console.error(`intake ${what} failed:`, e)
  return NextResponse.json({ ok: false, error: 'Something went wrong. Please try again.' }, { status: 500 })
}

export async function GET(_req: NextRequest, ctx: { params: Promise<{ token: string }> }) {
  try { return NextResponse.json({ ok: true, form: await readIntake((await ctx.params).token) }) } catch (e) { return fail(e, 'GET') }
}

export async function POST(req: NextRequest, ctx: { params: Promise<{ token: string }> }) {
  try {
    const body = await req.json().catch(() => null) as Record<string, unknown> | null
    if (!body) return NextResponse.json({ ok: false, error: 'Nothing to save.' }, { status: 400 })
    const form = await saveIntake((await ctx.params).token, body)
    if (body.submit === true) {
      // Tell Palmera a form came in. Best effort: the partner's save already succeeded.
      sendEmail({
        to: ADMIN_EMAILS[0], subject: `Partner form received: ${form.company || 'a business'}`.slice(0, 120),
        html: shell('Palmera · partner form', `${form.company || 'A business'} sent their form`,
          `<p style="color:#2a2119;font-size:14px">${esc(String(form.answers.offers.length))} offer(s), ${esc(String(form.files.photos.length))} photo(s)${form.files.logo ? ', a logo' : ''}. Open the business in the admin dashboard to read it under “Partner form”.</p>${button(`${SITE}/admin/directory`, 'Open Partners')}`),
      }).catch((e) => console.error('intake notify failed:', e))
    }
    return NextResponse.json({ ok: true, form })
  } catch (e) { return fail(e, 'POST') }
}
