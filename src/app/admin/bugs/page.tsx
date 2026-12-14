'use client'
// Bug reports partners sent from their dashboard, newest first. Open ones
// are the work; mark one fixed when it is done.
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { adminApi } from '@/lib/admin-client'
import type { BugView } from '@/lib/bug-reports'
import { ScreenHeader, Chip, GhostButton, PrimaryButton, EmptyState, Segmented, Skeleton } from '@/components/partner/ui'
import { timeAgo } from '../ui'
import { Bug } from 'lucide-react'

const faint: React.CSSProperties = { fontFamily: 'var(--font-sans)', fontSize: '12px', color: 'var(--pf-faint)' }
const ROLE: Record<string, string> = { owner: 'Owner', admin: 'Admin', manager: 'Manager', door: 'Door' }
/** "Chrome on macOS" from a user agent, good enough to reproduce with. */
const device = (ua: string) => {
  const os = /iPhone|iPad/.test(ua) ? 'iOS' : /Android/.test(ua) ? 'Android' : /Mac OS X/.test(ua) ? 'macOS' : /Windows/.test(ua) ? 'Windows' : /Linux/.test(ua) ? 'Linux' : ''
  const br = /Edg\//.test(ua) ? 'Edge' : /CriOS|Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : ''
  return [br, os].filter(Boolean).join(' on ')
}

export default function AdminBugs() {
  const [bugs, setBugs] = useState<BugView[] | null>(null)
  const [show, setShow] = useState<'open' | 'fixed'>('open')
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [zoom, setZoom] = useState('')

  useEffect(() => { adminApi<{ bugs: BugView[] }>('GET', '/api/admin/bugs').then((r) => setBugs(r.bugs)).catch((e) => { setBugs([]); setError((e as Error).message) }) }, [])
  const mark = async (b: BugView, status: 'open' | 'fixed') => {
    setBusy(b.id); setError('')
    try {
      await adminApi('POST', '/api/admin/bugs', { id: b.id, status })
      setBugs((l) => (l || []).map((x) => (x.id === b.id ? { ...x, status } : x)))
      window.dispatchEvent(new Event('palmera:bugs'))   // the menu count
    } catch (e) { setError((e as Error).message) }
    setBusy('')
  }
  const open = (bugs || []).filter((b) => b.status === 'open').length
  const rows = (bugs || []).filter((b) => b.status === show)

  return (
    <div className="pf-in">
      <ScreenHeader title="Bug reports" aside={<Segmented label="Show" value={show} onChange={setShow} options={[{ id: 'open', label: `Open${bugs ? ` (${open})` : ''}` }, { id: 'fixed', label: 'Fixed' }]} />} />
      {error && <p role="alert" style={{ ...faint, color: 'var(--pf-alert)', margin: '0 0 12px' }}>{error}</p>}
      {!bugs && <Skeleton height={120} />}
      {bugs && rows.length === 0 && <EmptyState icon={<Bug size={22} strokeWidth={1.5} />} title={show === 'open' ? 'Nothing open' : 'Nothing fixed yet'} body={show === 'open' ? 'Reports from partners show up here.' : 'Reports you mark as fixed move here.'} />}
      <div style={{ display: 'grid', gap: '12px', maxWidth: '920px' }}>
        {rows.map((b) => (
          <article key={b.id} className="pf-glass" style={{ borderRadius: '16px', padding: '16px 18px', display: 'flex', gap: '16px', alignItems: 'flex-start', flexWrap: 'wrap', opacity: busy === b.id ? 0.6 : 1 }}>
            {b.screenshot && (
              <button type="button" onClick={() => setZoom(b.screenshot!)} aria-label="Open the screenshot" style={{ flex: '0 0 168px', padding: 0, border: '1px solid var(--pf-border)', borderRadius: '10px', overflow: 'hidden', background: 'rgba(0,0,0,0.2)', cursor: 'zoom-in', lineHeight: 0 }}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={b.screenshot} alt="" loading="lazy" style={{ width: '168px', height: '108px', objectFit: 'cover', objectPosition: 'top' }} />
              </button>
            )}
            <div style={{ flex: '1 1 18rem', minWidth: 0 }}>
              <p style={{ fontFamily: 'var(--font-sans)', fontSize: '14.5px', lineHeight: 1.5, color: 'var(--pf-text)', margin: '0 0 10px', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{b.text}</p>
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
                {b.companyId
                  ? <Link href={`/admin/companies/${b.companyId}`} style={{ fontFamily: 'var(--font-sans)', fontSize: '12.5px', color: 'var(--pf-gold)', textDecoration: 'none' }}>{b.companyName || 'Business'}</Link>
                  : <span style={faint}>No business</span>}
                <span style={faint}>{[b.name || b.email, ROLE[b.role]].filter(Boolean).join(' · ')}</span>
                {b.createdAt && <span style={faint}>· {timeAgo(new Date(b.createdAt))}</span>}
              </div>
              <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginTop: '10px' }}>
                {b.page && <Chip tone="neutral">{b.page}</Chip>}
                {device(b.device) && <Chip tone="neutral">{device(b.device)}</Chip>}
                {b.screen && <Chip tone="neutral">{b.screen}</Chip>}
                {b.locale && <Chip tone="neutral">{b.locale.toUpperCase()}</Chip>}
              </div>
            </div>
            {b.status === 'open'
              ? <PrimaryButton disabled={!!busy} onClick={() => mark(b, 'fixed')}>Mark fixed</PrimaryButton>
              : <GhostButton disabled={!!busy} onClick={() => mark(b, 'open')}>Reopen</GhostButton>}
          </article>
        ))}
      </div>
      {zoom && (
        <div role="dialog" aria-modal="true" aria-label="Screenshot" onClick={() => setZoom('')} style={{ position: 'fixed', inset: 0, zIndex: 200, background: 'rgba(0,0,0,0.8)', display: 'grid', placeItems: 'center', padding: '20px', cursor: 'zoom-out' }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={zoom} alt="" style={{ maxWidth: '100%', maxHeight: '100%', borderRadius: '10px' }} />
        </div>
      )}
    </div>
  )
}
