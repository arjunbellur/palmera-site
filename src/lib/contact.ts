/** A phone number as the apps want it for a WhatsApp link: digits with the
 *  country code, written "+221771234567". Empty when it cannot be one.
 *  The apps open wa.me from the number on the LISTING, never the company
 *  (iOS 1.81 / Android 3.18), so the company's booking WhatsApp is copied
 *  onto each of its listings in this form. */
export function whatsappNumber(raw: unknown): string {
  let d = String(raw ?? '').replace(/\D/g, '')
  if (d.startsWith('00')) d = d.slice(2)
  return d.length >= 8 && d.length <= 15 ? `+${d}` : ''
}
