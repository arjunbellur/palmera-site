// Who may delete a review (Jordan, Dec 24 to 28 list: 99): the one Palmera
// account, under both of its addresses. Being an admin (src/lib/admin.ts) is
// not enough, so an admin added there later cannot delete. Server only: the
// page is told yes or no, never this list.
import { ADMIN_EMAILS } from './admin'

const SUPER_ADMIN_EMAILS: readonly string[] = ['palmeraexp@gmail.com', 'admin@palmeraexp.com']
export const isSuperAdmin = (u: { email?: string | null; email_verified?: boolean } | null | undefined): boolean =>
  !!u?.email && u.email_verified === true && ADMIN_EMAILS.includes(u.email) && SUPER_ADMIN_EMAILS.includes(u.email)
