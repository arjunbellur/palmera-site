'use client'
import { createContext, useContext } from 'react'
import type { Booking, Company, Provider, TeamRole } from '@/lib/schema'

export interface PartnerCtx {
  /** The OWNER of the selected business. Queries and writes that are keyed
   *  on the partner use this, so a team member acts on the owner's data. */
  uid: string
  /** The person signed in. Same as `uid` for an owner. */
  me: string
  /** Their role in the selected business. */
  role: TeamRole
  email: string
  provider: Provider | null
  /** Every ACTIVATED company this provider owns — the dashboard only shows live ones. */
  companies: Company[]
  company: Company | null
  /** LIVE bookings for the selected company — ONE subscription owned by the
   *  layout; Home/Reservations/Earnings read from here instead of opening
   *  their own (halves Firestore reads and listener count). */
  bookings: Booking[]
  bookingsLoaded: boolean
  /** This business pays its commission once, at cash-out (#101). */
  atCashout: boolean
  setCompanyId: (id: string) => void
  locale: 'fr' | 'en'
  setLocale: (l: 'fr' | 'en') => void
  /** Refetch provider + companies after an edit, keeping the selected company. */
  refresh: () => Promise<void>
  /** Replay the guided tour (Settings › Help, Home header). */
  startTour: () => void
}

export const PartnerContext = createContext<PartnerCtx | null>(null)

export function usePartner(): PartnerCtx {
  const ctx = useContext(PartnerContext)
  if (!ctx) throw new Error('usePartner must be used inside the /partner layout')
  return ctx
}
