'use client'
import { useEffect, useState } from 'react'

export type Locale = 'fr' | 'en'

/**
 * The user's language, from the `locale` cookie. The cookie follows the
 * device's language (middleware.ts) until the person picks one by hand.
 */
export function useLocale(): Locale {
  const [locale, setLocale] = useState<Locale>('fr')
  useEffect(() => {
    const m = document.cookie.match(/locale=([^;]+)/)
    if (m && (m[1] === 'fr' || m[1] === 'en')) setLocale(m[1])
  }, [])
  return locale
}

/** A language picked by hand: remembered for a year and no longer replaced
 *  by the device's language. */
export function rememberLocale(l: Locale) {
  document.cookie = `locale=${l}; path=/; max-age=31536000`
  document.cookie = 'lang_chosen=1; path=/; max-age=31536000'
}
