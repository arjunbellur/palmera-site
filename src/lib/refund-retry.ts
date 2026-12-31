// Asking for a failed refund to be sent again (Jordan, Dec 29: 113). The
// dashboard cannot send money: the payment server does, and only it. So a
// retry is a request the server picks up, and none of this shows until that
// server says it is ready. Server only.
//
//   admin_settings/refunds  written by the payment server
//     { retryLive: true, wallets: [{ currency, balance, provider? }], walletAt }
//   refund_retries/{bookingId}__{payer}   payer = 'host' or the co-payer's uid
//     { bookingId, payer, provider, reference, amountXof, refundId, attempt,
//       status: queued → sending → done | failed, failureCode, by, at }
//
// Why a guest cannot be paid twice: a share has exactly ONE document, a new
// request is accepted only when none is open, and `refundId` is chosen here
// once per request and must be the id the server gives pawaPay (or Stripe, as
// the idempotency key), so sending the same request again sends no more money.
import { randomUUID } from 'crypto'
import { FieldValue } from 'firebase-admin/firestore'
import { adminDb } from '@/lib/firebase-admin'
import { refundStateOf } from '@/lib/payments'
import { paymentRef, walletFor, type Wallet } from '@/lib/payment-ref'
import { receiptAmountXof } from '@/lib/refunds'
import type { Booking, PaymentReceipt } from '@/lib/schema'

export class RetryError extends Error { constructor(message: string, public status = 409) { super(message) } }
export type RetryStatus = 'queued' | 'sending' | 'done' | 'failed'
export interface RetryState { live: boolean; wallets: Wallet[]; walletAt: string | null; requests: Record<string, RetryStatus>; attempts: Record<string, { n: number; last: string | null }> }
type Attempt = { id: string; bookingId?: string; uid?: string; role?: string; depositId?: string; open?: boolean; status?: string; createdAt?: unknown }

export const retryKey = (bookingId: string, payer: string) => `${bookingId}__${payer}`
const iso = (v: unknown) => (v as { toDate?: () => Date } | null)?.toDate?.().toISOString() ?? null

/** Why this share's refund may not be sent again, or what to ask for. Pure. */
export function planRetry(b: Booking, payer: string, attempts: Attempt[], current: RetryStatus | null, wallets: Wallet[], notSentByHand: boolean): { provider: string; reference: string; amountXof: number } {
  const host = payer === 'host', r = host ? b.payment : b.copayPayments?.[payer]
  if (!r) throw new RetryError('There is no payment to refund here.', 404)
  if (host && b.status !== 'cancelled' && b.status !== 'declined') throw new RetryError('This booking is not cancelled.')
  if (r.provider !== 'pawapay' && r.provider !== 'stripe') throw new RetryError('This payment method cannot be refunded automatically.')
  const flagged = host ? undefined : b.copayRefunds?.[payer]
  if ((flagged ?? refundStateOf(r)) !== 'manual_review') throw new RetryError('This refund is not waiting: it was sent, is on its way, or was never due.')
  if (current && current !== 'failed') throw new RetryError(current === 'done' ? 'This refund has already been sent.' : 'This refund is already being sent again.')
  const ref = paymentRef(r)
  if (!ref) throw new RetryError('The payment has no reference, so it cannot be refunded automatically.')
  const mine = attempts.filter((a) => (a.depositId ? a.depositId === ref.id : host ? a.role === 'host' : a.uid === payer))
  if (mine.some((a) => a.open === true || !['FAILED', 'REJECTED'].includes(String(a.status).toUpperCase()))) throw new RetryError('An earlier refund for this payment is not finished, or went through. Check it at pawaPay first.')
  const byHand = host ? r.refundManual : (b.copayRefundManual ?? {})[payer] ?? r.refundManual
  if (byHand && r.provider !== 'pawapay') throw new RetryError('This refund was closed by hand, so it stays closed.')
  if (byHand && !notSentByHand) throw new RetryError('Someone marked this refund as sent by hand. Confirm that no money was sent before trying again.')
  const amountXof = receiptAmountXof(r, Math.round((Number(b.bookingTotal) || 0) / Math.max(1, Number(b.payersCount) || 1)))
  if (!(amountXof > 0)) throw new RetryError('The amount of this payment is not recorded.')
  const wallet = walletFor(wallets, r)
  if (wallet !== null && wallet < amountXof) throw new RetryError(`The pawaPay wallet holds ${wallet} XOF and this refund needs ${amountXof} XOF. Top it up first.`)
  return { provider: r.provider, reference: ref.id, amountXof }
}

async function settings() {
  const d = (await adminDb().collection('admin_settings').doc('refunds').get()).data() ?? {}
  const wallets = (Array.isArray(d.wallets) ? d.wallets : []).flatMap((w: Record<string, unknown>) => (Number.isFinite(Number(w?.balance)) && w?.currency ? [{ currency: String(w.currency).toUpperCase(), balance: Number(w.balance), provider: w.provider ? String(w.provider) : null }] : [])) as Wallet[]
  return { live: d.retryLive === true, wallets, walletAt: iso(d.walletAt) }
}

export async function retryState(): Promise<RetryState> {
  const db = adminDb()
  const [s, tries, asked] = await Promise.all([settings(), db.collection('pawapay_refunds').get(), db.collection('refund_retries').get()])
  const attempts: RetryState['attempts'] = {}
  for (const d of tries.docs) {
    const id = String(d.data().bookingId || ''), at = iso(d.data().createdAt), a = attempts[id] ?? { n: 0, last: null }
    attempts[id] = { n: a.n + 1, last: at && (!a.last || at > a.last) ? at : a.last }
  }
  return { ...s, requests: Object.fromEntries(asked.docs.map((d) => [d.id, d.data().status as RetryStatus])), attempts }
}

export async function requestRetry(args: { bookingId: string; payer: string; by: string; notSentByHand?: boolean }): Promise<{ status: RetryStatus; amountXof: number }> {
  if (!/^[A-Za-z0-9_-]{4,128}$/.test(args.bookingId) || !/^[A-Za-z0-9_-]{4,128}$/.test(args.payer)) throw new RetryError('That booking does not exist.', 404)
  const s = await settings()
  if (!s.live) throw new RetryError('Trying a refund again is not live yet: it needs the next payment server update.')
  const db = adminDb(), ref = db.collection('refund_retries').doc(retryKey(args.bookingId, args.payer))
  return db.runTransaction(async (tx) => {
    const [bk, cur, tries] = await Promise.all([tx.get(db.collection('bookings').doc(args.bookingId)), tx.get(ref), tx.get(db.collection('pawapay_refunds').where('bookingId', '==', args.bookingId))])
    if (!bk.exists) throw new RetryError('That booking does not exist.', 404)
    const plan = planRetry({ ...bk.data(), id: bk.id } as Booking, args.payer, tries.docs.map((d) => ({ ...d.data(), id: d.id })), cur.exists ? cur.data()!.status : null, s.wallets, args.notSentByHand === true)
    tx.set(ref, { bookingId: args.bookingId, payer: args.payer, ...plan, refundId: randomUUID(), attempt: (Number(cur.data()?.attempt) || 0) + 1, status: 'queued', failureCode: null, notSentByHand: args.notSentByHand === true, by: args.by, at: FieldValue.serverTimestamp() })
    tx.set(db.collection('admin_actions').doc(), { kind: 'refund_retry', by: args.by, bookingId: args.bookingId, payer: args.payer, amountXof: plan.amountXof, at: FieldValue.serverTimestamp() })
    return { status: 'queued' as const, amountXof: plan.amountXof }
  })
}
