'use client'
import { createContext, useContext } from 'react'
import type { RefundDueRow } from '@/lib/use-refunds-due'

// Mirrors PartnerContext: the layout authenticates once and shares the admin's
// email (needed for countersign records) with child pages, plus the refunds
// that have not reached a guest (one live list for the banner, the Money
// count and the Overview).
export const AdminContext = createContext<{ email: string; uid: string; refundsDue: { rows: RefundDueRow[]; total: number } }>({ email: '', uid: '', refundsDue: { rows: [], total: 0 } })
export const useAdmin = () => useContext(AdminContext)
