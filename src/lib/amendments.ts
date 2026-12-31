// Server only. Amendments to signed agreements (Jordan, Dec 29 #112).
//   agreement_amendments/{providerUid}_{number}     no client access
// draft -> sent -> signed by the partner -> countersigned by Palmera.
// The words can change only while it is a draft. Sending fixes them under a
// fingerprint, the partner's signature names that fingerprint, and nothing
// after that writes to the text again. A sent one nobody signed can be withdrawn.
import { createHash, randomBytes } from 'crypto'
import { adminDb } from './firebase-admin'
import { ContractError } from './contract-shape'
import { PALMERA_SIGNATORY, type AgreementLocale } from './partner-agreement'
import { cleanAmendment, type Amendment, type AmendmentStatus, type AmendmentText } from './amendment-shape'

type Doc = FirebaseFirestore.DocumentData
const COL = () => adminDb().collection('agreement_amendments')
const gone = () => new ContractError('That amendment was not found.', 404)
const refOf = (id: unknown) => {
  const s = String(id ?? '')
  if (!/^[A-Za-z0-9_-]{6,140}$/.test(s)) throw gone()
  return COL().doc(s)
}
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
export const amendmentPrint = (t: Pick<AmendmentText, 'title' | 'body'>): string =>
  createHash('sha256').update(JSON.stringify({ en: [t.title.en, t.body.en], fr: [t.title.fr, t.body.fr] })).digest('hex').slice(0, 16)

const view = (id: string, d: Doc): Amendment => ({
  id, providerId: d.providerId, partnerName: d.partnerName || '', number: d.number, status: d.status, title: d.title, reason: d.reason, body: d.body,
  agreementVersion: d.agreementVersion, agreementSignedAt: d.agreementSignedAt, versionId: d.versionId ?? null, createdAt: d.createdAt ?? null, sentAt: d.sentAt ?? null,
  emailedAt: d.emailedAt ?? null, emailError: d.emailError ?? null, signature: d.signature ?? null, countersign: d.countersign ?? null,
})
const note = (tx: FirebaseFirestore.Transaction, kind: string, by: string, a: { id: string; providerId?: string }) =>
  tx.set(adminDb().collection('admin_actions').doc(), { kind, by, at: new Date(), amendmentId: a.id, providerId: a.providerId ?? null })

async function signedProvider(uid: unknown) {
  const id = String(uid ?? '')
  if (!/^[A-Za-z0-9_-]{6,128}$/.test(id)) throw new ContractError('That partner was not found.', 404)
  const p = (await adminDb().collection('providers').doc(id).get()).data()
  if (!p) throw new ContractError('That partner was not found.', 404)
  if (!p.signoff?.signedAt) throw new ContractError('This partner has not signed the agreement yet. Change their contract instead.', 409)
  return { id, p }
}

export async function amendmentsOf(uid: string): Promise<Amendment[]> {
  const s = await COL().where('providerId', '==', uid).get()
  return s.docs.map((d) => view(d.id, d.data())).sort((a, b) => b.number - a.number)
}
/** What the partner may see: never a draft. */
export const amendmentsForPartner = async (uid: string) =>
  (await amendmentsOf(uid)).filter((a) => a.status !== 'draft' && a.status !== 'withdrawn').map((a) => ({ ...a, emailError: null }))
export async function amendmentsWith(status: AmendmentStatus): Promise<Amendment[]> {
  return (await COL().where('status', '==', status).get()).docs.map((d) => view(d.id, d.data()))
}
/** Every partner with a signed agreement. */
export async function signedPartners(): Promise<{ id: string; name: string }[]> {
  const s = await adminDb().collection('providers').where('signoff.signedAt', '>', '').get()
  return Promise.all(s.docs.map(async (d) => ({ id: d.id, name: await nameOf(d.id, d.data()) || d.id })))
}

/** The business that signed. Early sign-offs did not record its name. */
async function nameOf(uid: string, p: Doc | undefined): Promise<string> {
  if (p?.signoff?.businessName) return p.signoff.businessName
  const c = await adminDb().collection('companies').where('providerId', '==', uid).limit(1).get()
  return c.docs[0]?.data().legalName || c.docs[0]?.data().name || p?.fullName || ''
}
async function create(uid: unknown, text: AmendmentText, by: string, extra: Doc = {}): Promise<Amendment> {
  const { id: providerId, p } = await signedProvider(uid)
  for (let i = 0; i < 4; i++) {
    const number = Math.max(0, ...(await amendmentsOf(providerId)).map((a) => a.number)) + 1
    const ref = COL().doc(`${providerId}_${number}`)
    const doc = { providerId, partnerName: await nameOf(providerId, p), number, status: 'draft', ...text,
      agreementVersion: p.signoff.agreementVersion || '', agreementSignedAt: String(p.signoff.signedAt), createdAt: new Date().toISOString(), createdBy: by, ...extra }
    try { await ref.create(doc); return view(ref.id, doc) } catch (e) { if ((e as { code?: number }).code !== 6) throw e } // taken: next number
  }
  throw new ContractError('That did not save. Please try again.', 409)
}
export const createAmendment = (uid: unknown, raw: unknown, by: string) => create(uid, cleanAmendment(raw), by)

/** Move an amendment on, only from the state it must be in. */
async function step(id: unknown, from: AmendmentStatus, kind: string, by: string, change: (d: Doc) => Doc | null, wrong: string): Promise<Amendment> {
  const ref = refOf(id)
  return adminDb().runTransaction(async (tx) => {
    const d = (await tx.get(ref)).data()
    if (!d) throw gone()
    if (d.status !== from) throw new ContractError(wrong, 409)
    const next = change(d)
    if (next === null) tx.delete(ref); else tx.update(ref, next)
    note(tx, kind, by, { id: ref.id, providerId: d.providerId })
    return view(ref.id, { ...d, ...(next ?? {}) })
  })
}
const FIXED = 'It has been sent, so its text cannot change.'
export async function updateAmendment(id: unknown, raw: unknown, by: string) {
  const t = cleanAmendment(raw)
  return step(id, 'draft', 'amendment_edited', by, () => ({ ...t, updatedAt: new Date().toISOString(), updatedBy: by }), FIXED)
}
export const deleteAmendment = (id: unknown, by: string) => step(id, 'draft', 'amendment_deleted', by, () => null, 'Only a draft can be deleted.')
export const withdrawAmendment = (id: unknown, by: string) => step(id, 'sent', 'amendment_withdrawn', by, () => ({ status: 'withdrawn', withdrawnAt: new Date().toISOString(), withdrawnBy: by }), 'Only one that is waiting for a signature can be withdrawn.')

/** Email the partner about an amendment that is waiting for them. */
export async function emailAmendment(id: unknown, by: string): Promise<Amendment> {
  const ref = refOf(id), d = (await ref.get()).data()
  if (!d) throw gone()
  if (d.status !== 'sent') throw new ContractError('This amendment is not waiting for a signature.', 409)
  const a = view(ref.id, d), p = (await adminDb().collection('providers').doc(a.providerId).get()).data()
  const to = String(p?.email || '').trim()
  let emailError: string | null = EMAIL.test(to) ? null : 'no email address on this partner'
  if (!emailError) {
    const [{ sendEmail }, { amendmentToSign }, { partnerLang }] = await Promise.all([import('@/lib/email'), import('./email-templates'), import('./notify')])
    try { await sendEmail({ to, ...amendmentToSign({ id: a.id, number: a.number, title: a.title, reason: a.reason, lang: partnerLang(p) }) }) }
    catch (e) { emailError = (e instanceof Error ? e.message : String(e)).slice(0, 200) }
  }
  const now = new Date()
  await adminDb().collection('email_log').add({ kind: emailError ? (EMAIL.test(to) ? 'send_failed' : 'skipped') : 'amendment_to_sign', event: 'amendment_to_sign', ...(emailError ? { reason: emailError } : {}), ...(EMAIL.test(to) ? { to } : {}), by, sentAt: now, providerId: a.providerId, title: a.partnerName || null })
  const set = emailError ? { emailError } : { emailedAt: now.toISOString(), emailError: null }
  await ref.update(set)
  return { ...a, ...set }
}
export async function sendAmendment(id: unknown, by: string): Promise<Amendment> {
  const a = await step(id, 'draft', 'amendment_sent', by, (d) => ({ status: 'sent', versionId: amendmentPrint(d as AmendmentText), sentAt: new Date().toISOString(), sentBy: by }), 'It has already been sent.')
  return emailAmendment(a.id, by)
}
/** The same amendment for every partner who signed. The draft goes to its own
 *  partner; each of the others gets their own numbered copy. Safe to repeat:
 *  a partner who already has it is left out. */
export async function sendToEveryone(id: unknown, by: string): Promise<{ sent: string[]; notEmailed: string[]; failed: string[] }> {
  const ref = refOf(id), d = (await ref.get()).data()
  if (!d) throw gone()
  if (d.status !== 'draft' && !(d.status === 'sent' && d.batchId)) throw new ContractError('It has already been sent.', 409)
  const batchId: string = d.batchId ?? randomBytes(9).toString('hex')
  if (!d.batchId) await ref.update({ batchId })
  const text: AmendmentText = { title: d.title, reason: d.reason, body: d.body }
  const have = new Map((await COL().where('batchId', '==', batchId).get()).docs.map((x) => [String(x.data().providerId), { id: x.id, status: x.data().status as AmendmentStatus }]))
  have.set(String(d.providerId), { id: ref.id, status: d.status })
  const out = { sent: [] as string[], notEmailed: [] as string[], failed: [] as string[] }
  for (const p of await signedPartners()) {
    try {
      const mine = have.get(p.id)
      if (mine && mine.status !== 'draft') continue
      const a = await sendAmendment(mine?.id ?? (await create(p.id, text, by, { batchId })).id, by)
      out.sent.push(p.name); if (a.emailError) out.notEmailed.push(p.name)
    } catch (e) { console.error('amendment to', p.id, 'failed', e); out.failed.push(p.name) }
  }
  return out
}

/** The partner signs, as they signed the agreement. */
export async function signAmendment(uid: string, raw: { id?: unknown; versionId?: unknown; typedSignature?: unknown; signatoryRole?: unknown; accepted?: unknown; locale?: unknown }): Promise<Amendment> {
  const text = (v: unknown) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, 120)
  const typedSignature = text(raw.typedSignature), signatoryRole = text(raw.signatoryRole)
  if (!typedSignature || !signatoryRole || raw.accepted !== true) throw new ContractError('Name, title and agreement are needed to sign.')
  const locale: AgreementLocale = raw.locale === 'en' ? 'en' : 'fr'
  const p = (await adminDb().collection('providers').doc(uid).get()).data()
  const businessName = await nameOf(uid, p)
  return step(raw.id, 'sent', 'amendment_signed', `partner:${uid}`, (d) => {
    if (d.providerId !== uid) throw gone()
    if (d.versionId !== raw.versionId || amendmentPrint(d as AmendmentText) !== d.versionId) throw new ContractError('This text has changed. Open it again.', 409)
    return { status: 'signed', signature: { typedSignature, signatoryRole, businessName, signedAt: new Date().toISOString(), signedBy: p?.email || uid, versionId: d.versionId, locale } }
  }, 'This amendment is not waiting for a signature.')
}

/** Palmera countersigns, as the representative set for the agreements. */
export async function countersignAmendment(id: unknown, by: string): Promise<Amendment> {
  const rep = (await adminDb().collection('config').doc('countersignatory').get()).data()
  if (!rep?.name || !rep?.title) throw new ContractError('Set Palmera’s representative first, under Palmera countersignature.', 409)
  const a = await step(id, 'signed', 'amendment_countersigned', by, () => ({ status: 'countersigned', countersign: { signatoryName: rep.name, signatoryTitle: rep.title, signatoryEntity: PALMERA_SIGNATORY.entity, executedByEmail: by, executedAt: new Date().toISOString() } }), 'The partner has not signed it yet.')
  // Tell the partner. Never at the cost of the signature.
  try {
    const p = (await adminDb().collection('providers').doc(a.providerId).get()).data(), to = String(p?.email || '').trim()
    if (EMAIL.test(to)) {
      const [{ sendEmail }, { amendmentDone }, { partnerLang }] = await Promise.all([import('@/lib/email'), import('./email-templates'), import('./notify')])
      await sendEmail({ to, ...amendmentDone({ id: a.id, number: a.number, title: a.title, lang: partnerLang(p) }) })
      await adminDb().collection('email_log').add({ kind: 'amendment_countersigned', event: 'amendment_countersigned', to, by, sentAt: new Date(), providerId: a.providerId, title: a.partnerName || null })
    }
  } catch (e) { console.error('amendment countersigned mail failed', a.id, e) }
  return a
}
