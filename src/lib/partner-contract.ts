// Server only. A partner's own copy of the Partnership Agreement, edited by a
// Palmera admin before the partner signs (Eric, Dec 6: "edit each contract
// individually").
//
//   partner_contracts/{providerUid}                 the copy this partner signs
//   partner_contracts/{providerUid}/versions/{id}   every saved text, never changed
//
// Both are Admin-SDK only (no client rule): a partner reads their copy through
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
import { CUSTOM_PREFIX, ContractError, cleanPair, isCustomVersion, isStandardPair, rebased, type ContractPair } from './contract-shape'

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
}

const stored = (d: FirebaseFirestore.DocumentData): StoredContract => ({
  content: rebased({ en: d.en, fr: d.fr }, String(d.baseVersion || '')), versionId: String(d.versionId), baseVersion: String(d.baseVersion || ''),
  updatedAt: iso(d.updatedAt ?? d.savedAt), updatedBy: d.updatedBy ?? d.savedBy ?? null,
})

async function providerOf(uid: string) {
  const snap = await adminDb().collection('providers').doc(uid).get()
  if (!snap.exists) throw new ContractError('That partner was not found.', 404)
  return snap.data() as { fullName?: string; email?: string; signoff?: { signedAt?: string; agreementVersion?: string } | null }
}

async function versionOf(uid: string, versionId: string): Promise<ContractPair | null> {
  const v = await adminDb().collection(COL).doc(uid).collection('versions').doc(versionId).get()
  return v.exists ? { en: v.data()!.en, fr: v.data()!.fr } : null
}

/** Everything the admin editor needs for one partner. */
export async function contractState(rawUid: unknown): Promise<ContractState> {
  const uid = uidOf(rawUid)
  const provider = await providerOf(uid)
  const cur = await adminDb().collection(COL).doc(uid).get()
  const signoff = provider.signoff?.signedAt ? provider.signoff : null
  const signedVersion = signoff?.agreementVersion || ''
  return {
    custom: cur.exists ? stored(cur.data()!) : null,
    signed: signoff ? { versionId: signedVersion, signedAt: String(signoff.signedAt) } : null,
    signedContent: signoff && isCustomVersion(signedVersion) ? await versionOf(uid, signedVersion) : null,
    partnerName: provider.fullName || provider.email || '',
  }
}

/** Save the copy this partner will sign. Saving the standard text back is the
 *  same as resetting. Refused once the partner has signed. */
export async function saveContract(rawUid: unknown, raw: unknown, by: string): Promise<{ custom: StoredContract | null }> {
  const uid = uidOf(rawUid)
  const provider = await providerOf(uid)
  if (provider.signoff?.signedAt) throw new ContractError('This partner has already signed. A signed contract cannot be changed here; a change after signature needs a written amendment signed by both sides.', 409)
  const pair = cleanPair(raw)
  if (JSON.stringify(pair).length > 600_000) throw new ContractError('The contract is too long to save.')
  if (isStandardPair(pair)) { await resetContract(uid, by); return { custom: null } }
  const versionId = `${CUSTOM_PREFIX}${fingerprint(pair)}`
  const ref = adminDb().collection(COL).doc(uid)
  const now = new Date()
  const batch = adminDb().batch()
  batch.set(ref, { en: pair.en, fr: pair.fr, versionId, baseVersion: AGREEMENT_VERSION, updatedAt: now, updatedBy: by })
  // The version's id is the fingerprint of its text, so writing it twice
  // stores the same text: a version never changes.
  batch.set(ref.collection('versions').doc(versionId), { en: pair.en, fr: pair.fr, versionId, baseVersion: AGREEMENT_VERSION, savedAt: now, savedBy: by })
  batch.set(adminDb().collection('admin_actions').doc(), { kind: 'contract_saved', by, at: now, providerId: uid, versionId })
  await batch.commit()
  return { custom: { content: pair, versionId, baseVersion: AGREEMENT_VERSION, updatedAt: now.toISOString(), updatedBy: by } }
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

/** What the signed-in partner should be shown: the text they signed if it was
 *  their own copy, else the copy waiting for their signature, else null (the
 *  standard agreement). */
export async function contractForPartner(uid: string): Promise<{ content: ContractPair; versionId: string } | null> {
  const snap = await adminDb().collection('providers').doc(uid).get()
  const signoff = (snap.data()?.signoff ?? null) as { signedAt?: string; agreementVersion?: string } | null
  if (signoff?.signedAt) {
    const v = signoff.agreementVersion || ''
    if (!isCustomVersion(v)) return null
    const content = await versionOf(uid, v)
    // A custom version that cannot be found must never fall back to another text.
    if (!content) throw new ContractError('The signed contract could not be loaded.', 500)
    return { content, versionId: v }
  }
  const cur = await adminDb().collection(COL).doc(uid).get()
  return cur.exists ? { content: { en: cur.data()!.en, fr: cur.data()!.fr }, versionId: String(cur.data()!.versionId) } : null
}
