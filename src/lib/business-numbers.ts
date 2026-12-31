// A business's WhatsApp numbers (Jordan, Dec 24 to 28 list: 106): each with a
// label and what it receives, one of them the Message button's line. Pure.
//
// They are the `role: 'all'` rows of companies/{id}/private/staff_contacts,
// with two optional fields, `label` and `alerts`. A row without `alerts` is
// one from before: bookings and cancellations, as it always got. The number
// that already gets the alerts (alertWhatsApp) and the Message button's line
// (companies.whatsapp) are listed too, without being stored until changed.
import { alertWhatsApp, sendableWhatsApp } from './contact'

export interface NumberAlerts { bookings: boolean; cancellations: boolean; payouts: boolean }
export type AlertKey = keyof NumberAlerts
export const ALERT_KEYS: AlertKey[] = ['bookings', 'cancellations', 'payouts']
export interface NumberRow { phone: string; name: string; label: string; alerts?: NumberAlerts }
/** `main`: gets the alerts with the Confirm and Decline buttons. `message`: the apps' Message button writes to it. */
export interface BusinessNumber extends NumberRow { alerts: NumberAlerts; main: boolean; message: boolean }

type Loose = Record<string, unknown> | null | undefined
const LEGACY: NumberAlerts = { bookings: true, cancellations: true, payouts: false }
const NONE: NumberAlerts = { bookings: false, cancellations: false, payouts: false }
const text = (v: unknown, max: number) => String(v ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max)

export function cleanAlerts(v: unknown): NumberAlerts | undefined {
  if (!v || typeof v !== 'object') return undefined
  const a = v as Record<string, unknown>
  return { bookings: a.bookings === true, cancellations: a.cancellations === true, payouts: a.payouts === true }
}
export const alertsOf = (r: { alerts?: unknown }): NumberAlerts => cleanAlerts(r.alerts) ?? LEGACY

/** The stored business numbers, one row per phone. */
export function numberRows(list: unknown): NumberRow[] {
  const seen = new Set<string>()
  return (Array.isArray(list) ? list : []).flatMap((s: Loose) => {
    const phone = sendableWhatsApp(s?.phone)
    if (!phone || s?.role !== 'all' || seen.has(phone)) return []
    seen.add(phone)
    const alerts = cleanAlerts(s.alerts)
    return [{ phone, name: text(s.name, 60), label: text(s.label, 40), ...(alerts ? { alerts } : {}) }]
  })
}

/** Every number as the screen shows it, the Message line and the main one first. */
export function businessNumbers(list: unknown, company: Loose, provider: Loose): BusinessNumber[] {
  const stored = numberRows(list)
  const main = alertWhatsApp(provider, company), message = sendableWhatsApp(company?.whatsapp)
  const off = (provider?.notificationPrefs as Loose)?.whatsapp === false
  const ops = company?.operations as Loose
  const rows = stored.map((r) => ({ ...r, alerts: alertsOf(r), main: r.phone === main, message: r.phone === message }))
  for (const phone of new Set([message, main])) {
    if (!phone || rows.some((r) => r.phone === phone)) continue
    rows.push({ phone, label: '', name: phone === sendableWhatsApp(ops?.opsContactWhatsapp) ? text(ops?.opsContactName, 60) : '', alerts: phone === main && !off ? LEGACY : NONE, main: phone === main, message: phone === message })
  }
  const rank = (r: BusinessNumber) => (r.message ? 0 : r.main ? 1 : 2)
  return rows.sort((a, z) => rank(a) - rank(z))
}

/** The rows to store. A number that is only there because the business already
 *  had it stays unstored until somebody changes something about it. */
export function rowsToStore(next: NumberRow[], shown: BusinessNumber[], stored: NumberRow[]): NumberRow[] {
  const same = (a: NumberAlerts, b: NumberAlerts) => ALERT_KEYS.every((k) => a[k] === b[k])
  return next.flatMap((r) => {
    const was = stored.find((s) => s.phone === r.phone), view = shown.find((s) => s.phone === r.phone)
    if (!was && view && r.label === view.label && r.name === view.name && same(alertsOf(r), view.alerts)) return []
    return [{ phone: r.phone, name: r.name, label: r.label, ...(was && !was.alerts && same(alertsOf(r), LEGACY) ? {} : { alerts: alertsOf(r) }) }]
  })
}
