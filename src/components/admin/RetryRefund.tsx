'use client'
// "Retry refund" on one failed refund. Drawn only once the payment server
// has said it takes these requests (src/lib/refund-retry.ts).
import { useState } from 'react'
import { adminApi } from '@/lib/admin-client'
import { formatAmount } from '@/lib/money'
import { Chip, GhostButton, PrimaryButton } from '@/components/partner/ui'
import type { RetryState, RetryStatus } from '@/lib/refund-retry'

const small: React.CSSProperties = { fontFamily: 'var(--font-sans)', fontSize: '12px', color: 'var(--pf-muted)' }
export default function RetryRefund({ state, bookingId, payer, amount, wallet, marked, onAsked }: {
  state: RetryState | null; bookingId: string; payer: string; amount: number; /** XOF in the wallet; null = not known. */ wallet: number | null
  /** An admin once marked it as sent by hand. */ marked: boolean; onAsked: (s: RetryStatus) => void
}) {
  const [open, setOpen] = useState(false), [sure, setSure] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState('')
  if (!state?.live) return null
  const now = state.requests[`${bookingId}__${payer}`]
  if (now === 'queued' || now === 'sending') return <Chip tone="gold">Sending again</Chip>
  if (now === 'done') return <Chip tone="green">Sent again</Chip>
  const low = wallet !== null && wallet < amount
  const go = async () => {
    setBusy(true); setError('')
    try { const r = await adminApi<{ status: RetryStatus }>('POST', '/api/admin/refund-retry', { bookingId, payer, notSentByHand: marked && sure }); onAsked(r.status); setOpen(false) }
    catch (e) { setError((e as Error).message) }
    setBusy(false)
  }
  if (!open) return <GhostButton tone="gold" onClick={() => setOpen(true)}>Retry refund</GhostButton>
  return (
    <span role="alertdialog" aria-label="Retry this refund" style={{ display: 'flex', flexWrap: 'wrap', gap: '8px 10px', alignItems: 'center', flex: '1 1 100%' }}>
      <span style={{ ...small, color: low ? 'var(--pf-alert)' : 'var(--pf-muted)' }}>{low ? `Wallet too low: ${formatAmount(wallet)} XOF` : `Send ${formatAmount(amount)} XOF to the guest?${wallet !== null ? ` Wallet ${formatAmount(wallet)} XOF` : ''}`}</span>
      {marked && !low && <label style={{ ...small, display: 'flex', gap: '6px', alignItems: 'center' }}><input type="checkbox" checked={sure} onChange={(e) => setSure(e.target.checked)} />No money was sent by hand</label>}
      <GhostButton onClick={() => { setOpen(false); setError('') }} disabled={busy}>Cancel</GhostButton>
      {!low && <PrimaryButton onClick={go} disabled={busy || (marked && !sure)}>{busy ? 'Asking…' : 'Send it'}</PrimaryButton>}
      {error && <span role="alert" style={{ ...small, color: 'var(--pf-alert)' }}>{error}</span>}
    </span>
  )
}
