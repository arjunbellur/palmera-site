// The last chance before a listing goes live (Jordan, Dec 21 #61): the apps
// tell members about a new listing by themselves. A demo is never announced.
import type { Experience } from './schema'
export function confirmGoLive(e: Pick<Experience, 'status' | 'demo' | 'title'> | null | undefined, locale: 'fr' | 'en', title?: string): boolean {
  if (typeof window === 'undefined' || e?.status === 'published' || e?.demo) return true
  const name = title || e?.title || ''
  return window.confirm(locale === 'fr' ? `Publier « ${name} » ? Des membres seront prévenus par notification.` : `Publish “${name}”? Members will get a notification about it.`)
}
