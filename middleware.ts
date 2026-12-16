import { NextResponse } from 'next/server'
import type { NextRequest } from 'next/server'

// The site opens in the device's language (Jordan, Dec 15 Part 2): English
// when the browser or phone is in English, French for French and for any
// language Palmera does not support yet. A language picked by hand
// (`lang_chosen`) is kept and never overridden.
const YEAR = 60 * 60 * 24 * 365

/** The first language the device asks for: 'en' or 'fr'. */
export function deviceLocale(acceptLanguage: string | null): 'fr' | 'en' {
  const first = (acceptLanguage || '').split(',')
    .map((part) => { const [tag, q] = part.trim().split(';q='); return { tag: tag.toLowerCase(), q: q === undefined ? 1 : Number(q) || 0 } })
    .filter((x) => x.tag && x.tag !== '*' && x.q > 0)
    .sort((a, b) => b.q - a.q)[0]?.tag || ''
  return first === 'en' || first.startsWith('en-') ? 'en' : 'fr'
}

export function middleware(request: NextRequest) {
  const response = NextResponse.next()
  const current = request.cookies.get('locale')?.value
  const chosen = request.cookies.get('lang_chosen')?.value === '1'
  if (chosen && (current === 'fr' || current === 'en')) return response
  // Before this change every visitor was given "fr", so an "en" cookie can
  // only have been picked by hand: keep it as a choice.
  // `lang_auto` marks a language this code set, so it keeps following the device.
  const auto = request.cookies.get('lang_auto')?.value === '1'
  if (current === 'en' && !auto) {
    response.cookies.set('lang_chosen', '1', { path: '/', maxAge: YEAR })
    return response
  }
  const want = deviceLocale(request.headers.get('accept-language'))
  if (current !== want) response.cookies.set('locale', want, { path: '/', maxAge: YEAR })
  if (!auto) response.cookies.set('lang_auto', '1', { path: '/', maxAge: YEAR })
  return response
}

export const config = {
  matcher: ['/((?!_next|api|.*\\..*).*)'],
}
