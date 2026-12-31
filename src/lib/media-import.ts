// Bring a photo in from a link (server-only). Used by the AI connector so a
// listing can be finished without opening the dashboard (Eric, Dec 4).
//
// The server fetches an address somebody typed, so it is strict about where
// it goes: https only, public internet addresses only (checked again on each
// redirect), a size cap, a time limit, and the bytes must really be a JPEG,
// PNG or WebP (a menu may also be a PDF). Nothing fetched is ever executed
// or parsed beyond that.
import { lookup } from 'dns/promises'
import { isIP } from 'net'
import { randomBytes } from 'crypto'
import { adminBucket } from '@/lib/firebase-admin'
import { storeImage } from '@/lib/partner-intake'

export class MediaError extends Error {}

const MAX_IMAGE_BYTES = 15 * 1024 * 1024
/** The platform caps a request body near 4.5 MB; the browser shrinks first. */
export const MAX_UPLOAD_BYTES = 4 * 1024 * 1024
const MAX_MENU_BYTES = 10 * 1024 * 1024   // the dashboard's menu box takes the same
const MAX_PAGE_BYTES = 2 * 1024 * 1024
const TIMEOUT_MS = 15_000

/** True for addresses that are not on the public internet. */
export function isPrivateAddress(ip: string): boolean {
  const v = isIP(ip)
  if (v === 4) {
    const [a, b] = ip.split('.').map(Number)
    return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31)
      || (a === 192 && b === 168) || (a === 192 && b === 0) || (a === 198 && (b === 18 || b === 19)) || a >= 224
  }
  if (v === 6) {
    const s = ip.toLowerCase()
    if (s.startsWith('::ffff:')) return isPrivateAddress(s.slice(7))
    return s === '::' || s === '::1' || s.startsWith('fc') || s.startsWith('fd') || s.startsWith('fe8') || s.startsWith('fe9') || s.startsWith('fea') || s.startsWith('feb') || s.startsWith('ff')
  }
  return true
}

async function assertPublic(url: URL) {
  if (url.protocol !== 'https:') throw new MediaError('Only https links can be used.')
  if (url.username || url.password) throw new MediaError('That link cannot be used.')
  const host = url.hostname.replace(/^\[|\]$/g, '')
  const addrs = isIP(host) ? [{ address: host }] : await lookup(host, { all: true }).catch(() => [])
  if (!addrs.length || addrs.some((a) => isPrivateAddress(a.address))) throw new MediaError('That link cannot be reached from here.')
}

/** GET with every hop checked, a time limit and a byte cap. */
async function safeGet(raw: string, maxBytes: number, accept: string): Promise<{ buf: Buffer; contentType: string; finalUrl: URL }> {
  let url: URL
  try { url = new URL(String(raw).trim()) } catch { throw new MediaError('That is not a web address.') }
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS)
  try {
    for (let hop = 0; hop < 4; hop++) {
      await assertPublic(url)
      const res = await fetch(url, { redirect: 'manual', signal: ctrl.signal, headers: { accept, 'user-agent': 'PalmeraMediaImport/1.0' } })
      if (res.status >= 300 && res.status < 400) {
        const next = res.headers.get('location')
        if (!next) throw new MediaError('That link did not lead anywhere.')
        url = new URL(next, url); continue
      }
      if (!res.ok) throw new MediaError(`That link answered with an error (${res.status}).`)
      const declared = Number(res.headers.get('content-length') || 0)
      if (declared > maxBytes) throw new MediaError('That file is too large.')
      const chunks: Buffer[] = []; let size = 0
      const reader = res.body?.getReader()
      if (!reader) throw new MediaError('That link sent nothing back.')
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        size += value.byteLength
        if (size > maxBytes) { await reader.cancel().catch(() => {}); throw new MediaError('That file is too large.') }
        chunks.push(Buffer.from(value))
      }
      return { buf: Buffer.concat(chunks), contentType: res.headers.get('content-type') || '', finalUrl: url }
    }
    throw new MediaError('That link redirects too many times.')
  } catch (e) {
    if (e instanceof MediaError) throw e
    throw new MediaError((e as Error)?.name === 'AbortError' ? 'That link took too long to answer.' : 'That link could not be opened.')
  } finally { clearTimeout(timer) }
}

export function imageType(buf: Buffer): { ext: string; contentType: string } | null {
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { ext: 'jpg', contentType: 'image/jpeg' }
  if (buf.length > 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { ext: 'png', contentType: 'image/png' }
  if (buf.length > 12 && buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') return { ext: 'webp', contentType: 'image/webp' }
  return null
}

/** A link that already points into Palmera's own storage needs no copy. */
export function isOwnMedia(url: string): boolean {
  try {
    const u = new URL(url)
    return u.protocol === 'https:' && u.hostname === 'firebasestorage.googleapis.com' && u.pathname.startsWith(`/v0/b/${adminBucket().name}/o/`)
  } catch { return false }
}

/** Copy the photo at `url` into the partner's gallery folder; returns the stored link. */
export async function importPhoto(url: string, ownerUid: string): Promise<string> {
  if (isOwnMedia(url)) return url
  const { buf } = await safeGet(url, MAX_IMAGE_BYTES, 'image/*')
  const type = imageType(buf)
  if (!type) throw new MediaError('That link is not a JPEG, PNG or WebP photo. If it is a web page, use find_photos_on_page to get the photo addresses on it.')
  const owner = ownerUid.replace(/[^A-Za-z0-9_-]/g, '') || 'unassigned'
  return storeImage(`partners/${owner}/gallery/${Date.now()}_${randomBytes(6).toString('hex')}.${type.ext}`, buf, type.contentType)
}

/** Store a photo that arrived as bytes (an upload from the admin screen)
 *  under the partner's own folder. JPEG, PNG or WebP by its first bytes. */
export async function storePhotoBytes(buf: Buffer, ownerUid: string, folder: string): Promise<string> {
  if (buf.length === 0 || buf.length > MAX_UPLOAD_BYTES) throw new MediaError('That photo is too large. Try a smaller one.')
  const type = imageType(buf)
  if (!type) throw new MediaError('Only JPEG, PNG or WebP photos can be added.')
  const owner = ownerUid.replace(/[^A-Za-z0-9_-]/g, '') || 'unassigned'
  const dir = folder.replace(/[^A-Za-z0-9_-]/g, '') || 'gallery'
  return storeImage(`partners/${owner}/${dir}/${Date.now()}_${randomBytes(6).toString('hex')}.${type.ext}`, buf, type.contentType)
}

/** Copy the menu at `url` (a PDF, or a photo of the menu) into the partner's
 *  menu folder for that listing, the same place the dashboard's menu box
 *  uploads to. A link already in Palmera's storage is reused as it is. */
export async function importMenu(url: string, ownerUid: string, listingId: string): Promise<{ url: string; kind: 'pdf' | 'image' }> {
  if (isOwnMedia(url)) {
    const path = decodeURIComponent(new URL(url).pathname).toLowerCase()
    return { url, kind: path.endsWith('.pdf') ? 'pdf' : 'image' }
  }
  const { buf } = await safeGet(url, MAX_MENU_BYTES, 'application/pdf,image/*')
  // A PDF may carry a few bytes before its header.
  const isPdf = buf.subarray(0, 1024).includes('%PDF-')
  const type = isPdf ? { ext: 'pdf', contentType: 'application/pdf' } : imageType(buf)
  if (!type) throw new MediaError('That link is not a PDF or a JPEG, PNG or WebP image. If it is a web page that shows the menu, the link needed is the address of the PDF or the image itself.')
  const owner = ownerUid.replace(/[^A-Za-z0-9_-]/g, '') || 'unassigned'
  const listing = listingId.replace(/[^A-Za-z0-9_-]/g, '') || 'new'
  const stored = await storeImage(`partners/${owner}/experience_${listing}_menu/${Date.now()}_${randomBytes(6).toString('hex')}.${type.ext}`, buf, type.contentType)
  return { url: stored, kind: isPdf ? 'pdf' : 'image' }
}

/** The bytes behind a link a chat app made for an attached file, under the
 *  same rules as any other link. What they are is checked by the caller. */
export const fetchFile = async (url: string, maxBytes: number): Promise<Buffer> => (await safeGet(url, maxBytes, 'application/pdf,image/*')).buf

/** The photo addresses a web page shows: its share image first, then its
 *  images in page order. Addresses only: nothing is copied. */
export async function photosOnPage(pageUrl: string): Promise<{ page: string; photos: string[] }> {
  const { buf, contentType, finalUrl } = await safeGet(pageUrl, MAX_PAGE_BYTES, 'text/html,*/*')
  if (imageType(buf)) return { page: finalUrl.href, photos: [finalUrl.href] }
  if (!/html|xml/i.test(contentType)) throw new MediaError('That link is not a web page.')
  const html = buf.toString('utf8')
  const found: string[] = []
  const add = (v: string | undefined) => {
    if (!v) return
    try {
      const u = new URL(v.replace(/&amp;/g, '&').trim(), finalUrl)
      if (u.protocol !== 'https:' || /\.(svg|gif|ico)(\?|$)/i.test(u.pathname)) return
      if (!found.includes(u.href)) found.push(u.href)
    } catch { /* not an address */ }
  }
  for (const m of html.matchAll(/<meta[^>]+(?:property|name)=["'](?:og:image(?::secure_url)?|twitter:image)["'][^>]*>/gi)) add(m[0].match(/content=["']([^"']+)["']/i)?.[1])
  for (const m of html.matchAll(/<img\b[^>]*>/gi)) {
    const tag = m[0]
    // The largest candidate in srcset, else src (or the lazy-load attribute).
    const set = tag.match(/\bsrcset=["']([^"']+)["']/i)?.[1]
    if (set) {
      const best = set.split(',').map((p) => p.trim().split(/\s+/)).map(([u, w]) => ({ u, w: parseFloat(w) || 0 })).sort((a, b) => b.w - a.w)[0]
      add(best?.u)
    } else add(tag.match(/\b(?:data-src|src)=["']([^"']+)["']/i)?.[1])
  }
  return { page: finalUrl.href, photos: found.slice(0, 40) }
}
