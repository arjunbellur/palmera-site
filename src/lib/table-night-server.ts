// Reads and changes one night of numbered tables. Server only: the browser
// cannot open `table_holds`. A block is a hold with `blocked: true`.
import type { Firestore } from 'firebase-admin/firestore'
import { blockedUntil, holdId, isNight, nightEnd, nightOf, tableState, type HoldBooking, type NightTable, type TableHold, type TableNight } from './table-night'

type Doc = FirebaseFirestore.DocumentData
export class TableError extends Error { constructor(message: string, public status: number, public fr: string) { super(message) } }
const ms = (v: unknown) => (v as { toMillis?: () => number } | null)?.toMillis?.() ?? null
const numbersOf = (o: Doc) => (Array.isArray(o.tableNumbers) ? o.tableNumbers : []).map((n: unknown) => String(n).trim()).filter(Boolean) as string[]

export async function readTableNight(db: Firestore, expId: string, exp: Doc, wanted: string | null, now = Date.now()): Promise<TableNight> {
  const start = exp.scheduleType === 'one_time' ? ms(exp.eventDate) : null
  const night = start !== null ? nightOf(start) : isNight(wanted) ? wanted : nightOf(now)
  const [options, snap] = await Promise.all([
    db.collection('experiences').doc(expId).collection('options').get(),
    db.collection('table_holds').where('expId', '==', expId).where('night', '==', night).get(),
  ])
  const holds = snap.docs.map((d) => d.data() as TableHold)
  const ids = [...new Set(holds.filter((h) => !h.blocked && h.bookingId).map((h) => String(h.bookingId)))]
  const found = ids.length ? await db.getAll(...ids.map((i) => db.collection('bookings').doc(i))) : []
  const bookings = new Map(found.filter((s) => s.exists).map((s) => [s.id, s.data() as HoldBooking]))
  const order = new Map(((exp.optionGroups ?? []) as Doc[]).map((g, i) => [g.id, Number(g.sortOrder ?? i)]))
  const types = options.docs.map((d) => ({ id: d.id, o: d.data() })).filter(({ id, o }) => numbersOf(o).length || holds.some((h) => h.optionId === id))
    .sort((a, b) => (order.get(a.o.groupId) ?? 0) - (order.get(b.o.groupId) ?? 0) || Number(a.o.sortOrder ?? 0) - Number(b.o.sortOrder ?? 0))
    .map(({ id, o }) => {
      const own = holds.filter((h) => h.optionId === id), listed = numbersOf(o)
      const one = (number: string): NightTable => {
        const h = own.find((x) => String(x.number) === number), b = h ? bookings.get(String(h.bookingId)) : null
        const state = tableState(h, b, now), spot = ((o.tableSpots ?? []) as Doc[]).find((s) => String(s.number) === number)
        return {
          number, state, ...(spot ? { x: Number(spot.x), y: Number(spot.y) } : {}),
          ...(state === 'booked' || state === 'paying' ? { guest: String(b?.customerName || '').trim(), bookingId: String(h!.bookingId) } : {}),
          ...(state === 'blocked' ? { note: String(h!.note || ''), by: String(h!.by || '') } : {}),
        }
      }
      // A number taken off the listing after it was booked still shows.
      const gone = [...new Set(own.map((h) => String(h.number)))].filter((n) => !listed.includes(n)).map(one).filter((t) => t.state !== 'free')
      return { optionId: id, name: String(o.name || ''), color: typeof o.color === 'string' ? o.color : null, tables: [...listed.map(one), ...gone] }
    }).filter((t) => t.tables.length > 0)
  const plan = String(exp.tablePlanUrl || '')
  return { night, fixed: start !== null, past: nightEnd(night) <= now, plan: /^https:\/\//.test(plan) ? plan : null, types }
}

export async function setTableBlock(db: Firestore, a: { expId: string; optionId: string; night: unknown; number: unknown; block: boolean; note?: unknown; by: string }, now = Date.now()): Promise<void> {
  const number = String(a.number ?? '').trim(), { night } = a
  if (!isNight(night) || !number) throw new TableError('Pick a night and a table.', 400, 'Choisissez une soirée et une table.')
  const ref = db.collection('table_holds').doc(holdId(a.expId, a.optionId, night, number))
  await db.runTransaction(async (tx) => {
    const hold = (await tx.get(ref)).data() as TableHold | undefined
    if (!a.block) {
      if (!hold) return
      if (hold.blocked !== true) throw new TableError('This table is held by a booking.', 409, 'Cette table est prise par une réservation.')
      tx.delete(ref)
      return
    }
    if (nightEnd(night) <= now) throw new TableError('This night is over.', 400, 'Cette soirée est terminée.')
    const option = (await tx.get(db.collection('experiences').doc(a.expId).collection('options').doc(a.optionId))).data()
    if (!option || !numbersOf(option).includes(number)) throw new TableError('This table is no longer on the listing.', 404, 'Cette table n’est plus sur l’annonce.')
    if (hold && hold.blocked !== true) {
      const booking = hold.bookingId ? (await tx.get(db.collection('bookings').doc(String(hold.bookingId)))).data() as HoldBooking | undefined : null
      if (tableState(hold, booking, now) !== 'free') throw new TableError('This table was just taken.', 409, 'Cette table vient d’être prise.')
    }
    const doc: TableHold = { expId: a.expId, optionId: a.optionId, night, number, bookingId: 'manual', uid: '', at: blockedUntil(night), blocked: true, note: String(a.note ?? '').trim().slice(0, 120), by: a.by.slice(0, 80) }
    tx.set(ref, doc)
  })
}
