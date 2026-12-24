// Who a booking belongs to, when telling guests apart. Someone who paid on
// the web has no account yet (`customerId` null), so their phone or email
// stands in: without it every web guest would look like the same person.
export const guestKey = (b: { customerId?: unknown; customerPhone?: unknown; customerEmail?: unknown }): string =>
  String(b.customerId || b.customerPhone || b.customerEmail || '')
