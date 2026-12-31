// Gathers what is on record about the people in a set of bookings and builds
// each party (src/lib/party.ts). Server only: members' profiles and other
// people's invitations are closed to the browser.
import { adminDb } from '@/lib/firebase-admin'
import type { Booking, OptionGroup } from '@/lib/schema'
import { buildParty, type Party } from './party'

type Doc = FirebaseFirestore.DocumentData
const chunk = <T,>(a: T[], n: number) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n))

export async function partiesFor(companyId: string, bookingIds: string[], phones: boolean): Promise<Record<string, Party>> {
  const db = adminDb()
  const getMany = async (col: string, ids: string[]) => (await Promise.all(chunk(ids, 100).map((c) => db.getAll(...c.map((i) => db.collection(col).doc(i)))))).flat()
  // Another business's booking is left out, whatever id was asked for.
  const bookings = (await getMany('bookings', [...new Set(bookingIds)])).filter((s) => s.exists && s.data()?.companyId === companyId).map((s) => ({ ...(s.data() as Doc), id: s.id }) as Booking & { id: string })
  if (bookings.length === 0) return {}

  const accepted = new Map<string, string[]>()
  const group = bookings.filter((b) => (Number(b.guestCount) || 1) > 1).map((b) => b.id)
  const listings = [...new Set(bookings.map((b) => String(b.experienceId || '')).filter(Boolean))]
  const [invites, listed] = await Promise.all([
    Promise.all(chunk(group, 30).map((c) => db.collection('invites').where('bookingId', 'in', c).get())),
    getMany('experiences', listings),
  ])
  const hostOf = new Map(bookings.map((b) => [b.id, String(b.customerId || '')]))
  for (const d of invites.flatMap((s) => s.docs)) {
    const v = d.data(), id = String(v.bookingId), host = hostOf.get(id)
    if (v.status !== 'accepted' || v.type === 'share' || !host) continue
    // A join request runs the other way: the guest asked, the host accepted.
    const [from, to] = v.type === 'join_request' ? [v.inviteeId, v.inviterId] : [v.inviterId, v.inviteeId]
    if (from === host && to) accepted.set(id, [...(accepted.get(id) ?? []), String(to)])
  }

  const groups = new Map(listed.map((s) => [s.id, (s.data()?.optionGroups ?? null) as OptionGroup[] | null]))

  const uids = [...new Set(bookings.flatMap((b) => [
    ...(b.customerName && (b.customerPhone || !phones) ? [] : [b.customerId]), ...(Array.isArray(b.copayUids) ? b.copayUids : []), ...Object.values(b.coveredBy ?? {}),
    ...(accepted.get(b.id) ?? []), ...(Array.isArray(b.ticketHolders) ? b.ticketHolders.flatMap((h) => [h?.uid, h?.paidByUid]) : []),
  ]).filter((u): u is string => typeof u === 'string' && /^[A-Za-z0-9_-]{4,128}$/.test(u)))]
  const people = new Map((await getMany('profiles', uids)).filter((s) => s.exists).map((s) => {
    const p = s.data() as Doc
    return [s.id, { name: String(p.name || '').trim(), ...(phones ? { phone: String(p.phone || p.whatsapp || '').trim() } : {}) }]
  }))
  if (phones) {
    // Most members' number sits in their private contact card.
    const missing = uids.filter((u) => people.has(u) && !people.get(u)!.phone)
    const cards = (await Promise.all(chunk(missing, 100).map((c) => db.getAll(...c.map((u) => db.collection('profiles').doc(u).collection('private').doc('contact')))))).flat()
    cards.forEach((s, i) => { const phone = String(s.data()?.phone || '').trim(); if (phone) people.get(missing[i])!.phone = phone })
  }
  return Object.fromEntries(bookings.map((b) => [b.id, buildParty(b, { accepted: accepted.get(b.id), people, groups: groups.get(String(b.experienceId)) ?? null, phones })]))
}
