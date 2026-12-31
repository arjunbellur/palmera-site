// Upload links: how files reach the AI connector. Claude cannot pass a file
// through a tool call here, only text (ChatGPT can: see saveChatFiles). So the assistant makes a
// link, the person opens it and drops their photos or PDFs on the page, and
// the files land in Palmera's storage. The assistant then reads the stored
// links (get_uploads) and uses them like any other photo or menu link.
// No login: the link carries a token, stored only as its hash. Server only.
import { createHash, randomBytes } from 'crypto'
import { FieldValue } from 'firebase-admin/firestore'
import { adminDb } from '@/lib/firebase-admin'
import { MAX_UPLOAD_BYTES, MediaError, fetchFile, imageType } from '@/lib/media-import'
import { storeImage } from '@/lib/partner-intake'

export class UploadError extends Error {
  constructor(message: string, public status = 400) { super(message) }
}
export interface UploadedFile { url: string; kind: 'image' | 'pdf'; name: string }
export const UPLOAD_LINK_HOURS = 48
export const UPLOAD_MAX_FILES = 40

const hash = (token: string) => createHash('sha256').update(token).digest('hex')
const COL = 'upload_links'
const cleanName = (v: unknown) => String(v ?? '').replace(/[\u0000-\u001f<>"\\]/g, '').trim().slice(0, 80) || 'file'

export async function createUploadLink(args: { by: string; origin: string; note?: string }) {
  const token = `up_${randomBytes(24).toString('base64url')}`
  const id = hash(token)
  const expiresAt = new Date(Date.now() + UPLOAD_LINK_HOURS * 3600_000)
  await adminDb().collection(COL).doc(id).set({ shortId: id.slice(0, 24), createdBy: args.by, note: cleanName(args.note ?? '').slice(0, 80), files: [], createdAt: FieldValue.serverTimestamp(), expiresAt })
  // The id cannot be turned back into the link, so it is safe to keep in a chat.
  return { url: `${args.origin}/upload/${token}`, uploadId: id.slice(0, 24), expiresAt: expiresAt.toISOString() }
}

async function load(token: string) {
  if (!/^up_[A-Za-z0-9_-]{20,64}$/.test(token)) throw new UploadError('This link is not valid.', 404)
  const ref = adminDb().collection(COL).doc(hash(token))
  const snap = await ref.get()
  const d = snap.data()
  if (!snap.exists || !d) throw new UploadError('This link is not valid.', 404)
  const exp = d.expiresAt?.toDate?.() as Date | undefined
  if (exp && exp.getTime() < Date.now()) throw new UploadError('This link has expired. Ask the assistant for a new one.', 410)
  return { ref, d, id: snap.id }
}
const filesOf = (d: FirebaseFirestore.DocumentData): UploadedFile[] => (Array.isArray(d.files) ? d.files : []).map((f: UploadedFile) => ({ url: String(f.url), kind: f.kind === 'pdf' ? 'pdf' : 'image', name: String(f.name || 'file') }))

export async function readUploadLink(token: string) {
  const { d } = await load(token)
  return { note: String(d.note || ''), files: filesOf(d), max: UPLOAD_MAX_FILES }
}

/** What a file is, by its first bytes and never by its name. */
function typeOf(buf: Buffer) {
  const isPdf = buf.subarray(0, 1024).includes('%PDF-')
  const type = isPdf ? { ext: 'pdf', contentType: 'application/pdf' } : imageType(buf)
  if (!type) throw new UploadError('Only JPEG, PNG or WebP photos and PDF files can be added.', 415)
  return { ...type, isPdf }
}

/** Files attached to a ChatGPT chat: fetched from the links it gives the
 *  tool, checked like an upload, and stored. */
export const CHAT_FILES_MAX = 6
const CHAT_FILE_BYTES = 15 * 1024 * 1024   // the same as a photo given by link
export async function saveChatFiles(files: unknown): Promise<{ files: UploadedFile[]; notSaved: { name: string; why: string }[] }> {
  const list = (Array.isArray(files) ? files : []).filter((f): f is Record<string, unknown> => !!f && typeof f === 'object' && typeof (f as Record<string, unknown>).download_url === 'string')
  if (!list.length) throw new UploadError('No file came through. Use create_upload_link instead.')
  if (list.length > CHAT_FILES_MAX) throw new UploadError(`${CHAT_FILES_MAX} files at a time.`)
  const batch = randomBytes(12).toString('hex')
  const out = { files: [] as UploadedFile[], notSaved: [] as { name: string; why: string }[] }
  for (const [i, r] of (await Promise.allSettled(list.map(async (f) => {
    const buf = await fetchFile(String(f.download_url), CHAT_FILE_BYTES), t = typeOf(buf)
    const url = await storeImage(`partners/unassigned/uploads_${batch}/${Date.now()}_${randomBytes(6).toString('hex')}.${t.ext}`, buf, t.contentType)
    return { url, kind: t.isPdf ? 'pdf' as const : 'image' as const, name: cleanName(f.file_name) }
  }))).entries()) {
    if (r.status === 'fulfilled') out.files.push(r.value)
    // The link itself is private to the chat: only the name is repeated.
    else out.notSaved.push({ name: cleanName(list[i].file_name), why: r.reason instanceof MediaError || r.reason instanceof UploadError ? r.reason.message : 'could not be saved' })
  }
  return out
}

export async function addUpload(token: string, buf: Buffer, name: unknown) {
  const { ref, d, id } = await load(token)
  if (buf.length === 0 || buf.length > MAX_UPLOAD_BYTES) throw new UploadError('That file is too large (4 MB at most).', 413)
  const { isPdf, ...type } = typeOf(buf)
  const before = filesOf(d)
  if (before.length >= UPLOAD_MAX_FILES) throw new UploadError(`This link already holds ${UPLOAD_MAX_FILES} files. Ask the assistant for a new one.`)
  const url = await storeImage(`partners/unassigned/uploads_${id.slice(0, 24)}/${Date.now()}_${randomBytes(6).toString('hex')}.${type.ext}`, buf, type.contentType)
  const file: UploadedFile = { url, kind: isPdf ? 'pdf' : 'image', name: cleanName(name) }
  await ref.update({ files: FieldValue.arrayUnion(file), updatedAt: FieldValue.serverTimestamp() })
  return { note: String(d.note || ''), files: [...before, file], max: UPLOAD_MAX_FILES }
}

/** For the connector: the files dropped on a link, by the id it was given. */
export async function uploadsById(uploadId: string) {
  if (!/^[a-f0-9]{24}$/.test(uploadId)) throw new UploadError('uploadId is the id create_upload_link returned')
  const db = adminDb()
  const snap = await db.collection(COL).where('shortId', '==', uploadId).limit(1).get()
  if (snap.empty) throw new UploadError('No upload link has that id.', 404)
  const d = snap.docs[0].data()
  const exp = d.expiresAt?.toDate?.() as Date | undefined
  return { files: filesOf(d), linkStillOpen: !exp || exp.getTime() > Date.now() }
}
