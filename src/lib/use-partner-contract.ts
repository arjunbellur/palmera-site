'use client'
// The agreement text a signed-in partner must be shown: their own copy when
// Palmera prepared one, else the standard text. While this is loading, or if
// it failed, the caller must NOT show (or let the partner sign) the standard
// text, because a partner with their own copy would be signing the wrong one.
import { useCallback, useEffect, useState } from 'react'
import { auth } from '@/lib/firebase'
import { AGREEMENT_VERSION, getAgreement, type AgreementContent, type AgreementLocale } from '@/lib/partner-agreement'
import type { ContractPair } from '@/lib/contract-shape'

type Loaded = { content: ContractPair; versionId: string } | null
export interface PartnerContract {
  state: 'loading' | 'ready' | 'error'
  /** The text for a language. Only meaningful when state is 'ready'. */
  content: (locale: AgreementLocale) => AgreementContent
  /** What to record as `signoff.agreementVersion`. */
  versionId: string
  /** True when this partner has their own copy. */
  custom: boolean
  retry: () => void
}

/** `signedVersion`: the version this partner signed, once they have. */
export function usePartnerContract(uid: string | null | undefined, signedVersion?: string | null): PartnerContract {
  const [state, setState] = useState<PartnerContract['state']>('loading')
  const [loaded, setLoaded] = useState<Loaded>(null)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    if (!uid) return
    let live = true
    setState('loading')
    ;(async () => {
      try {
        const token = await auth.currentUser?.getIdToken()
        const res = await fetch('/api/partner/contract', { headers: { authorization: `Bearer ${token ?? ''}` }, cache: 'no-store' })
        const data = await res.json().catch(() => null) as { ok?: boolean; custom?: Loaded } | null
        if (!res.ok || !data?.ok) throw new Error('load failed')
        if (live) { setLoaded(data.custom ?? null); setState('ready') }
      } catch { if (live) setState('error') }
    })()
    return () => { live = false }
  }, [uid, attempt])
  const content = useCallback((locale: AgreementLocale) => (loaded ? (loaded.content[locale] ?? loaded.content.fr) : getAgreement(locale, signedVersion)), [loaded, signedVersion])
  return { state, content, versionId: loaded ? loaded.versionId : AGREEMENT_VERSION, custom: !!loaded, retry: () => setAttempt((n) => n + 1) }
}
