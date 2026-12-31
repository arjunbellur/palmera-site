// Where a reservation was made (Jordan, Dec 24 to 28 list: 107). Web bookings
// carry `source: 'web'` (src/lib/web-pay-server.ts); the apps write no source.
export type BookingSource = 'app' | 'web'
export const bookingSource = (b: object): BookingSource => ((b as { source?: unknown }).source === 'web' ? 'web' : 'app')
export const sourceLabel = (s: BookingSource, fr: boolean) => (s === 'web' ? (fr ? 'Site web' : 'Website') : 'App')
/** The line on WhatsApp alerts. */
export const sourceLine = (b: object, fr: boolean) => (bookingSource(b) === 'web'
  ? (fr ? 'Réservé via le site web' : 'Booked on the website')
  : (fr ? 'Réservé via l’app Palmera' : 'Booked in the Palmera app'))
