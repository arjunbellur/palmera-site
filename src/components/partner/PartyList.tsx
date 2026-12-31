'use client'
// The people in a reservation: name, ticket, paid, scanned (item 93).
import { useEffect, useRef, useState } from 'react'
import { adminApi } from '@/lib/admin-client'
import type { Booking, EventOrder } from '@/lib/schema'
import { guestLabel, paidLabel, scanLabel, type Party, type PartyPerson } from '@/lib/party'
import { Chip } from './ui'

type Parties = Record<string, Party>
const MAX = 200
export async function fetchParties(companyId: string, ids: string[]): Promise<Parties> {
  const out: Parties = {}
  for (let i = 0; i < ids.length; i += MAX) Object.assign(out, (await adminApi<{ parties: Parties }>('POST', '/api/partner/party', { companyId, bookingIds: ids.slice(i, i + MAX) })).parties)
  return out
}

/** The party of each booking shown, kept fresh as they change. A failed read
 *  leaves the page exactly as it is without this. */
export function useParties(companyId: string | undefined, bookings: Booking[], orders: EventOrder[] = []): Parties {
  const [parties, setParties] = useState<Parties>({})
  const known = useRef(new Map<string, string>())
  const stamp = (b: Booking) => JSON.stringify([b.status, b.guestCount, b.paidCount, b.paymentStatus, b.payment?.status, b.payment?.refundState, b.checkedInGuests, (b as { checkedInUids?: unknown }).checkedInUids, b.ticketHolders, b.selections, orders.filter((o) => o.bookingId === b.id).map((o) => [o.id, o.paymentStatus, o.status])])
  const wanted = bookings.filter((b) => b.id).map((b) => [b.id!, stamp(b)] as const)
  const sig = JSON.stringify(wanted)
  useEffect(() => { known.current = new Map(); setParties({}) }, [companyId])
  useEffect(() => {
    const due = (JSON.parse(sig) as [string, string][]).filter(([id, s]) => known.current.get(id) !== s)
    if (!companyId || due.length === 0) return
    let live = true
    const timer = setTimeout(() => {
      fetchParties(companyId, due.map(([id]) => id)).then((r) => {
        if (!live) return
        due.forEach(([id, s]) => known.current.set(id, s))
        setParties((p) => ({ ...p, ...r }))
      }).catch((e) => console.error('party load failed:', e))
    }, 400)
    return () => { live = false; clearTimeout(timer) }
  }, [companyId, sig])
  return parties
}

const PAID_TONE: Record<string, 'green' | 'gold' | 'neutral' | 'alert'> = { paid: 'green', unpaid: 'gold', refunded: 'neutral', free: 'neutral', venue: 'neutral' }
const sans: React.CSSProperties = { fontFamily: 'var(--font-sans)', fontSize: '12px', color: 'var(--pf-faint)' }

export function PartyList({ party, fr, compact = false }: { party: Party; fr: boolean; compact?: boolean }) {
  const line = (p: PartyPerson, i: number) => {
    const under = [p.ticket, p.buyer && party.people.length > 1 ? (fr ? 'A réservé' : 'Booked') : '', p.paid === 'paid' && p.paidBy ? paidLabel(p, fr) : ''].filter(Boolean).join(' · ')
    return (
      <div key={p.key} style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', padding: compact ? '5px 0' : '9px 0', borderTop: i && !compact ? '1px solid var(--pf-border)' : 'none' }}>
        <div style={{ flex: '1 1 8rem', minWidth: 0 }}>
          <div style={{ ...sans, fontSize: compact ? '12.5px' : '13.5px', color: p.name ? 'var(--pf-text)' : 'var(--pf-muted)', overflowWrap: 'anywhere' }}>{guestLabel(p, fr)}</div>
          {under && <div style={{ ...sans, fontSize: '11.5px', overflowWrap: 'anywhere' }}>{under}</div>}
          {p.phone && <a href={`tel:${p.phone}`} style={{ ...sans, color: 'var(--pf-gold)' }}>{p.phone}</a>}
        </div>
        {p.paid && <Chip tone={PAID_TONE[p.paid]}>{paidLabel({ ...p, paidBy: null }, fr)}</Chip>}
        {p.scanned !== null && <Chip tone={p.scanned ? 'gold' : 'neutral'}>{scanLabel(p, fr)}</Chip>}
      </div>
    )
  }
  return (
    <div>
      {party.tickets && <div style={{ ...sans, padding: '4px 0' }}>{party.tickets}</div>}
      {party.bottlesToPick && <div style={{ ...sans, color: 'var(--pf-gold)', padding: '4px 0' }}>{fr ? 'Bouteilles : pas encore choisies' : 'Bottles: not chosen yet'}</div>}
      {party.people.map(line)}
      {party.otherScans > 0 && <div style={{ ...sans, padding: '6px 0' }}>{fr ? `+${party.otherScans} billet${party.otherScans > 1 ? 's' : ''} scanné${party.otherScans > 1 ? 's' : ''} sans nom` : `+${party.otherScans} scanned ticket${party.otherScans > 1 ? 's' : ''} with no name`}</div>}
    </div>
  )
}
