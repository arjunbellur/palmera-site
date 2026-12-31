// The processor's own reference for a payment, so nobody has to search
// Stripe or pawaPay for it (Jordan, Dec 29: 113). Pure.
import type { Booking, PaymentReceipt } from './schema'

export interface PaymentRef { label: 'Stripe' | 'pawaPay' | 'PayDunya'; id: string; /** Opens it at the processor. Only Stripe has an address we can build. */ href: string | null }
export function paymentRef(r: PaymentReceipt | null | undefined): PaymentRef | null {
  if (!r) return null
  const f = r as { paymentIntentId?: string | null; sessionId?: string | null; depositId?: string | null; checkoutId?: string | null; token?: string | null }
  if (r.provider === 'stripe') {
    const id = f.paymentIntentId || f.sessionId
    return id ? { label: 'Stripe', id, href: /^pi_/.test(id) ? `https://dashboard.stripe.com/payments/${id}` : `https://dashboard.stripe.com/search?query=${encodeURIComponent(id)}` } : null
  }
  const id = r.provider === 'pawapay' ? f.depositId || f.checkoutId : r.provider === 'paydunya' ? f.token : null
  return id ? { label: r.provider === 'pawapay' ? 'pawaPay' : 'PayDunya', id, href: null } : null
}
/** The booker's payment first, then each guest who paid a share. */
export function paymentRefs(b: Pick<Booking, 'payment' | 'copayPayments'>): PaymentRef[] {
  const all = [b.payment, ...Object.values(b.copayPayments ?? {})].map(paymentRef).filter((x): x is PaymentRef => !!x)
  return all.filter((x, i) => all.findIndex((y) => y.id === x.id) === i)
}

/** One pawaPay wallet, as the payment server last reported it. */
export interface Wallet { currency: string; balance: number; provider: string | null }
/** What the wallet refunds leave from holds for this payment, or null when
 *  the server has not said. A wallet can be one per operator or shared. */
export function walletFor(wallets: Wallet[], r: PaymentReceipt | null | undefined): number | null {
  if (r?.provider !== 'pawapay') return null
  const xof = wallets.filter((w) => w.currency === 'XOF')
  return (xof.find((w) => w.provider && w.provider === (r as { mmProvider?: string }).mmProvider) ?? xof.find((w) => !w.provider))?.balance ?? null
}
