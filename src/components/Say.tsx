'use client'
import { useLocale } from '@/lib/use-locale'

/** One short text in the visitor's language, for pages built ahead of time. */
export default function Say({ fr, en }: { fr: string; en: string }) {
  return <>{useLocale() === 'fr' ? fr : en}</>
}
