// Server only. A partner's own copy of the Partnership Agreement, edited by a
// Palmera admin before the partner signs (Eric, Dec 6: "edit each contract
// individually").
//
//   partner_contracts/{providerUid}                 the copy this partner signs
//   partner_contracts/{providerUid}/versions/{id}   every saved text, never changed
//   standard_agreement/current                      the standard text, once an admin changed it
//   standard_agreement/current/versions/{id}        every standard text saved, never changed
//
// All are Admin-SDK only (no client rule): a partner reads their copy through
// /api/partner/contract, an admin edits through /api/admin/contracts.
//
// What keeps a signed contract honest:
//   - every save also writes an unchangeable version, named by a fingerprint
//     of its text; the partner's sign-off records that name
//     (`signoff.agreementVersion = "custom-<fingerprint>"`), so the exact text
//     they accepted can always be shown again, even if an admin saved a newer
//     text while they were reading;
//   - once the partner has signed, saving and resetting are refused.
import { createHash } from 'crypto'
import { adminDb } from './firebase-admin'
import { AGREEMENT_VERSION } from './partner-agreement'
import { CUSTOM_PREFIX, STANDARD_PREFIX, ContractError, cleanPair, isStoredVersion, isStandardPair, rebased, repointed, standardContract, type ContractPair } from './contract-shape'

const COL = 'partner_contracts'
const iso = (v: unknown): string | null => {
  const d = v && typeof (v as { toDate?: unknown }).toDate === 'function' ? (v as { toDate: () => Date }).toDate() : v instanceof Date ? v : null
  return d ? d.toISOString() : null
}
export const fingerprint = (pair: ContractPair): string => createHash('sha256').update(JSON.stringify({ en: pair.en, fr: pair.fr })).digest('hex').slice(0, 16)
const uidOf = (v: unknown): string => {
  const s = String(v ?? '').trim()
  if (!/^[A-Za-z0-9_-]{6,128}$/.test(s)) throw new ContractError('That partner was not found.', 404)
  return s
}

export interface StoredContract {
  content: ContractPair
  versionId: string
  baseVersion: string
  updatedAt: string | null
  updatedBy: string | null
}
export interface ContractState {
  /** The copy this partner will sign, or null when they get the standard text. */
  custom: StoredContract | null
  /** Set once the partner has signed: nothing can be changed after. */
  signed: { versionId: string; signedAt: string } | null
  /** The text that was signed, when it was a partner-specific one. */
  signedContent: ContractPair | null
  partnerName: string
  /** The standard text new partners get today, and its version. */
  standard: ContractPair
  standardVersion: string
}

// ── The standard agreement ──────────────────────────────────────────────────
const STANDARD = () => adminDb().collection('standard_agreement').doc('current')
/** `text`: as the editors use it, each section numbered by its place.
 *  `ids`: the same text, each section named by its place in the site's own. */
interface Standard { text: ContractPair; ids: ContractPair; versionId: string; stored: boolean }
const numbered = (p: ContractPair): ContractPair => ({ en: { ...p.en, sections: p.en.sections.map((s, i) => ({ ...s, origin: i })) }, fr: { ...p.fr, sections: p.fr.sections.map((s, i) => ({ ...s, origin: i })) } })
export async function currentStandard(): Promise<Standard> {
  const d = (await STANDARD().get()).data()
  if (!d) { const p = standardContract(); return { text: p, ids: p, versionId: AGREEMENT_VERSION, stored: false } }
  const ids = { en: d.en, fr: d.fr } as ContractPair
  return { text: numbered(ids), ids, versionId: String(d.versionId), stored: true }
}
async function standardIds(versionId: string): Promise<ContractPair> {
  if (!versionId.startsWith(STANDARD_PREFIX)) return standardContract()
  const v = (await STANDARD().collection('versions').doc(versionId).get()).data()
  return v ? { en: v.en, fr: v.fr } : standardContract()
}
/** Change the text NEW signatures get. `null` goes back to the site's own.
 *  Signed agreements keep the text they were signed with; copies made for one
 *  partner are not touched. `seen`: the version the change was made from. */
export async function saveStandard(raw: unknown, seen: string, by: string): Promise<{ versionId: string }> {
  const now = new Date(), db = adminDb()
  const pair = raw === null ? null : cleanPair(raw, standardContract())
  if (pair && JSON.stringify(pair).length > 600_000) throw new ContractError('The agreement is too long to save.')
  const back = !pair || isStandardPair(pair)
  const versionId = back ? AGREEMENT_VERSION : `${STANDARD_PREFIX}${fingerprint(pair!)}`
  await db.runTransaction(async (tx) => {
    const cur = await tx.get(STANDARD())
    if ((cur.exists ? String(cur.data()!.versionId) : AGREEMENT_VERSION) !== seen) throw new ContractError('The standard agreement was changed in the meantime. Read it again first.', 409)
    if (versionId === seen) return
    if (back) tx.delete(STANDARD())
    else {
      const doc = { en: pair!.en, fr: pair!.fr, versionId, baseVersion: AGREEMENT_VERSION }
      tx.set(STANDARD(), { ...doc, updatedAt: now, updatedBy: by })
      tx.set(STANDARD().collection('versions').doc(versionId), { ...doc, savedAt: now, savedBy: by })
    }
    tx.set(db.collection('admin_actions').doc(), { kind: 'standard_agreement_saved', by, at: now, versionId, from: seen })
  })
  return { versionId }
}

async function stored(d: FirebaseFirestore.DocumentData, std: Standard): Promise<StoredContract> {
  const base = String(d.baseVersion || ''), pair = rebased({ en: d.en, fr: d.fr }, base)
  const moved = base === std.versionId || (!std.stored && !base.startsWith(STANDARD_PREFIX)) ? pair : repointed(pair, await standardIds(base), std.ids)
  return {
  content: moved, versionId: String(d.versionId), baseVersion: String(d.baseVersion || ''),
  updatedAt: iso(d.updatedAt ?? d.savedAt), updatedBy: d.updatedBy ?? d.savedBy ?? null,
  }
}

async function providerOf(uid: string) {
  const snap = await adminDb().collection('providers').doc(uid).get()
  if (!snap.exists) throw new ContractError('That partner was not found.', 404)
  return snap.data() as { fullName?: string; email?: string; signoff?: { signedAt?: string; agreementVersion?: string } | null }
}

async function versionOf(uid: string, versionId: string): Promise<ContractPair | null> {
  const v = await (versionId.startsWith(STANDARD_PREFIX) ? STANDARD() : adminDb().collection(COL).doc(uid)).collection('versions').doc(versionId).get()
  return v.exists ? { en: v.data()!.en, fr: v.data()!.fr } : null
}

/** Everything the admin editor needs for one partner. */
export async function contractState(rawUid: unknown): Promise<ContractState> {
  const uid = uidOf(rawUid)
  const provider = await providerOf(uid)
  const [cur, std] = await Promise.all([adminDb().collection(COL).doc(uid).get(), currentStandard()])
  const signoff = provider.signoff?.signedAt ? provider.signoff : null
  const signedVersion = signoff?.agreementVersion || ''
  return {
    custom: cur.exists ? await stored(cur.data()!, std) : null,
    signed: signoff ? { versionId: signedVersion, signedAt: String(signoff.signedAt) } : null,
    signedContent: signoff && isStoredVersion(signedVersion) ? await versionOf(uid, signedVersion) : null,
    partnerName: provider.fullName || provider.email || '',
    standard: std.text, standardVersion: std.versionId,
  }
}

/** Save the copy this partner will sign. Saving the standard text back is the
 *  same as resetting. Refused once the partner has signed. */
export async function saveContract(rawUid: unknown, raw: unknown, by: string): Promise<{ custom: StoredContract | null }> {
  const uid = uidOf(rawUid)
  const provider = await providerOf(uid)
  if (provider.signoff?.signedAt) throw new ContractError('This partner has already signed. A signed contract cannot be changed here; a change after signature needs a written amendment signed by both sides.', 409)
  const std = await currentStandard()
  const pair = cleanPair(raw, std.text)
  if (JSON.stringify(pair).length > 600_000) throw new ContractError('The contract is too long to save.')
  if (isStandardPair(pair, std.text)) { await resetContract(uid, by); return { custom: null } }
  const versionId = `${CUSTOM_PREFIX}${fingerprint(pair)}`
  const ref = adminDb().collection(COL).doc(uid)
  const now = new Date()
  const batch = adminDb().batch()
  batch.set(ref, { en: pair.en, fr: pair.fr, versionId, baseVersion: std.versionId, updatedAt: now, updatedBy: by })
  // The version's id is the fingerprint of its text, so writing it twice
  // stores the same text: a version never changes.
  batch.set(ref.collection('versions').doc(versionId), { en: pair.en, fr: pair.fr, versionId, baseVersion: std.versionId, savedAt: now, savedBy: by })
  batch.set(adminDb().collection('admin_actions').doc(), { kind: 'contract_saved', by, at: now, providerId: uid, versionId })
  await batch.commit()
  return { custom: { content: pair, versionId, baseVersion: std.versionId, updatedAt: now.toISOString(), updatedBy: by } }
}

/** Back to the standard agreement. Saved versions are kept. */
export async function resetContract(rawUid: unknown, by: string): Promise<void> {
  const uid = uidOf(rawUid)
  const provider = await providerOf(uid)
  if (provider.signoff?.signedAt) throw new ContractError('This partner has already signed. A signed contract cannot be changed here.', 409)
  const ref = adminDb().collection(COL).doc(uid)
  if (!(await ref.get()).exists) return
  const batch = adminDb().batch()
  batch.delete(ref)
  batch.set(adminDb().collection('admin_actions').doc(), { kind: 'contract_reset', by, at: new Date(), providerId: uid })
  await batch.commit()
}

/** What the signed-in partner should be shown: the text they signed if it is
 *  in the database, else the copy waiting for their signature, else the
 *  standard text an admin saved, else null (the text that comes with the site). */
export async function contractForPartner(uid: string): Promise<{ content: ContractPair; versionId: string } | null> {
  const snap = await adminDb().collection('providers').doc(uid).get()
  const signoff = (snap.data()?.signoff ?? null) as { signedAt?: string; agreementVersion?: string } | null
  if (signoff?.signedAt) {
    const v = signoff.agreementVersion || ''
    if (!isStoredVersion(v)) return null
    const content = await versionOf(uid, v)
    // A custom version that cannot be found must never fall back to another text.
    if (!content) throw new ContractError('The signed contract could not be loaded.', 500)
    return { content, versionId: v }
  }
  const cur = await adminDb().collection(COL).doc(uid).get()
  if (cur.exists) return { content: { en: cur.data()!.en, fr: cur.data()!.fr }, versionId: String(cur.data()!.versionId) }
  const std = await currentStandard()
  return std.stored ? { content: std.ids, versionId: std.versionId } : null
}
