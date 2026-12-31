'use client'
// The same amendment page, for a partner who has signed but has no live
// business yet and so cannot open /partner.
import { useEffect, useState } from 'react'
import { useParams } from 'next/navigation'
import AmendmentView from '@/components/partner/AmendmentView'

export default function OnboardingAmendment() {
  const [locale, setLocale] = useState<'fr' | 'en'>('fr')
  useEffect(() => { if (/locale=en/.test(document.cookie)) setLocale('en') }, [])
  return <AmendmentView id={decodeURIComponent(String(useParams<{ id: string }>()?.id || ''))} locale={locale} backTo="/dashboard/settings" />
}
