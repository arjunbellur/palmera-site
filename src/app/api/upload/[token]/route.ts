// Upload link (see src/lib/upload-links.ts): read what the link holds, or
// add one file. The page shrinks photos first, so a request stays under the
// platform's body limit. The server checks the bytes are a real JPEG, PNG,
// WebP or PDF.
//
//   GET  /api/upload/<token>
//   POST /api/upload/<token>   multipart: file, name
import { NextRequest, NextResponse } from 'next/server'
import { UploadError, addUpload, readUploadLink } from '@/lib/upload-links'

export const dynamic = 'force-dynamic'
type Ctx = { params: Promise<{ token: string }> }
const fail = (e: unknown, what: string) => {
  if (e instanceof UploadError) return NextResponse.json({ ok: false, error: e.message }, { status: e.status })
  console.error(`upload link ${what} failed:`, e)
  return NextResponse.json({ ok: false, error: 'That did not work. Please try again.' }, { status: 500 })
}

export async function GET(_req: NextRequest, ctx: Ctx) {
  try { return NextResponse.json({ ok: true, link: await readUploadLink((await ctx.params).token) }) }
  catch (e) { return fail(e, 'read') }
}

export async function POST(req: NextRequest, ctx: Ctx) {
  try {
    const data = await req.formData().catch(() => null)
    const file = data?.get('file')
    if (!(file instanceof Blob)) return NextResponse.json({ ok: false, error: 'No file was received.' }, { status: 400 })
    return NextResponse.json({ ok: true, link: await addUpload((await ctx.params).token, Buffer.from(await file.arrayBuffer()), data?.get('name')) })
  } catch (e) { return fail(e, 'add') }
}
