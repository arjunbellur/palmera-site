// Partner intake form: add the logo or one photo. The browser shrinks each
// photo before sending, so a request stays well under the platform's body
// limit. The server checks the bytes are a real JPEG, PNG or WebP.
//
//   POST /api/intake/<token>/upload   multipart: kind = logo | photo, file
import { NextRequest, NextResponse } from 'next/server'
import { IntakeError, addIntakeFile } from '@/lib/partner-intake'

export const dynamic = 'force-dynamic'

export async function POST(req: NextRequest, ctx: { params: Promise<{ token: string }> }) {
  try {
    const data = await req.formData().catch(() => null)
    const file = data?.get('file')
    const kind = data?.get('kind') === 'logo' ? 'logo' : 'photo'
    if (!(file instanceof Blob)) return NextResponse.json({ ok: false, error: 'No photo was received.' }, { status: 400 })
    const form = await addIntakeFile((await ctx.params).token, kind, Buffer.from(await file.arrayBuffer()))
    return NextResponse.json({ ok: true, form })
  } catch (e) {
    if (e instanceof IntakeError) return NextResponse.json({ ok: false, error: e.message }, { status: e.status })
    console.error('intake upload failed:', e)
    return NextResponse.json({ ok: false, error: 'The photo could not be added. Please try again.' }, { status: 500 })
  }
}
