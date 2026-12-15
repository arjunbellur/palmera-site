// Rewards partners (Jordan, Dec 14): the businesses where members can redeem
// their Palmera rewards, chosen and ordered by Palmera. Server only.
//
//   config/rewards_partners.partners = [          the array order is the order shown
//     { companyId, name, from: 'YYYY-MM-DD' | null, until: 'YYYY-MM-DD' | null,
//       rewards: [{ title, rewardId: string | null, limitPerMember: number | null }] }, …]
//   A partner is live between `from` and `until` (Dakar days; null = no limit).
//   `rewardId` is the app's own reward id when the reward is one of its
//   catalogue; `limitPerMember` null = no limit.
import { FieldValue } from 'firebase-admin/firestore'
import { adminDb } from '@/lib/firebase-admin'

export class RewardsError extends Error {}
export interface PartnerReward { title: string; rewardId: string | null; limitPerMember: number | null }
export interface RewardsPartner { companyId: string; name: string; from: string | null; until: string | null; rewards: PartnerReward[] }
const DAY = /^\d{4}-\d{2}-\d{2}$/
const MAX = 60

export async function getRewardsPartners(): Promise<RewardsPartner[]> {
  const d = (await adminDb().collection('config').doc('rewards_partners').get()).data()
  return Array.isArray(d?.partners) ? d.partners as RewardsPartner[] : []
}

/** Replace the whole ordered list. Names are refreshed from the businesses. */
export async function saveRewardsPartners(raw: unknown, by: string): Promise<RewardsPartner[]> {
  if (!Array.isArray(raw)) throw new RewardsError('partners must be a list')
  if (raw.length > MAX) throw new RewardsError(`at most ${MAX} rewards partners`)
  const db = adminDb()
  const seen = new Set<string>()
  const out: RewardsPartner[] = []
  for (const r of raw as Record<string, unknown>[]) {
    const companyId = String(r?.companyId ?? '').trim()
    if (!/^[A-Za-z0-9_-]{4,128}$/.test(companyId)) throw new RewardsError('each partner needs a companyId')
    if (seen.has(companyId)) continue
    seen.add(companyId)
    const co = await db.collection('companies').doc(companyId).get()
    if (!co.exists) throw new RewardsError(`business ${companyId} does not exist`)
    const name = String(co.data()?.name || '')
    const from = r.from ? String(r.from) : null, until = r.until ? String(r.until) : null
    for (const [k, v] of [['from', from], ['until', until]] as const) if (v && (!DAY.test(v) || Number.isNaN(Date.parse(v)))) throw new RewardsError(`${name}: ${k} must be a date, YYYY-MM-DD`)
    if (from && until && until < from) throw new RewardsError(`${name}: until is before from`)
    const rewards = (Array.isArray(r.rewards) ? r.rewards as Record<string, unknown>[] : []).slice(0, 20).flatMap((x) => {
      const title = String(x?.title ?? '').replace(/\s+/g, ' ').trim().slice(0, 80)
      if (!title) return []
      const n = Number(x?.limitPerMember)
      return [{ title, rewardId: x?.rewardId ? String(x.rewardId).trim().slice(0, 40) : null, limitPerMember: Number.isInteger(n) && n > 0 && n <= 999 ? n : null }]
    })
    out.push({ companyId, name, from, until, rewards })
  }
  await db.collection('config').doc('rewards_partners').set({ partners: out, updatedAt: FieldValue.serverTimestamp(), updatedBy: by })
  await db.collection('admin_actions').add({ kind: 'rewards_partners_saved', by, count: out.length, companyIds: out.map((p) => p.companyId), at: new Date() })
  return out
}
