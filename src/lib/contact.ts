/** Where partners and visitors write to Palmera. A group inbox. */
export const SUPPORT_EMAIL = 'contact@palmeraexp.com'

/** A phone number as the apps want it for a WhatsApp link: digits with the
 *  country code, written "+221771234567". Empty when it cannot be one.
 *  The apps open wa.me from the number on the LISTING, never the company
 *  (iOS 1.81 / Android 3.18), so the company's booking WhatsApp is copied
 *  onto each of its listings in this form. */
/** A number WhatsApp can be sent to, "+221771234567", or ''. Stricter than
 *  `whatsappNumber`: a nine-digit Senegalese mobile typed without its
 *  country code gets 221, and anything too short to carry one is refused. */
export function sendableWhatsApp(raw: unknown): string {
  let d = String(raw ?? '').replace(/\D/g, '')
  if (d.startsWith('00')) d = d.slice(2)
  if (d.length === 9 && d.startsWith('7')) d = `221${d}`
  return d.length >= 10 && d.length <= 15 ? `+${d}` : ''
}

/** "+221 77 123 45 67" for a Senegalese number; others as stored. */
export function prettyPhone(n: string): string {
  const m = /^\+221(\d{2})(\d{3})(\d{2})(\d{2})$/.exec(n)
  return m ? `+221 ${m[1]} ${m[2]} ${m[3]} ${m[4]}` : n
}

type Loose = object | null | undefined
const field = (o: Loose, k: string): unknown => (o as Record<string, unknown> | null | undefined)?.[k]
/** Where a business's booking alerts go on WhatsApp: the person who handles
 *  bookings day to day if one is named, else the business's WhatsApp, else
 *  the account holder's own. '' when there is no usable number. */
export function alertWhatsApp(provider: Loose, company: Loose): string {
  const ops = field(field(company, 'operations') as Loose, 'opsContactWhatsapp')
  for (const n of [ops, field(company, 'whatsapp'), field(provider, 'whatsapp')]) {
    const ok = sendableWhatsApp(n)
    if (ok) return ok
  }
  return ''
}

export function whatsappNumber(raw: unknown): string {
  let d = String(raw ?? '').replace(/\D/g, '')
  if (d.startsWith('00')) d = d.slice(2)
  return d.length >= 8 && d.length <= 15 ? `+${d}` : ''
}
