'use client'
// Admin: every review on Palmera, newest first. Only the super admin is
// shown Delete, and only their request is accepted (api/admin/reviews).
import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Star } from 'lucide-react'
import { adminApi } from '@/lib/admin-client'
import type { ReviewRow } from '@/lib/reviews'
import { Chip, EmptyState, GhostButton, ScreenHeader, Skeleton } from '@/components/partner/ui'
import { DangerButton, formatDate, glass, inputStyle } from '../ui'

const small: React.CSSProperties = { fontFamily: 'var(--font-sans)', fontSize: '12px', color: 'var(--pf-muted)' }
const NONE = '-'

export default function AdminReviews() {
  const router = useRouter()
  const [rows, setRows] = useState<ReviewRow[] | null>(null)
  const [canDelete, setCanDelete] = useState(false)
  const [error, setError] = useState('')
  const [biz, setBiz] = useState(''), [stars, setStars] = useState(''), [from, setFrom] = useState(''), [to, setTo] = useState('')
  const [asking, setAsking] = useState(''), [busy, setBusy] = useState(false)
  useEffect(() => {
    adminApi<{ reviews: ReviewRow[]; canDelete: boolean }>('GET', '/api/admin/reviews')
      .then((r) => { setRows(r.reviews); setCanDelete(r.canDelete) }).catch((e) => { setRows([]); setError((e as Error).message) })
  }, [])
  const all = rows ?? []
  const shown = all.filter((r) => (!biz || (r.business || NONE) === biz) && (!stars || r.stars === Number(stars)) && (!from || (r.at || '').slice(0, 10) >= from) && (!to || (!!r.at && r.at.slice(0, 10) <= to)))
  const average = shown.length ? shown.reduce((t, r) => t + r.stars, 0) / shown.length : 0
  const remove = async (id: string) => {
    setBusy(true); setError('')
    try { await adminApi('DELETE', `/api/admin/reviews?id=${encodeURIComponent(id)}`); setRows((l) => (l ?? []).filter((r) => r.id !== id)); setAsking('') }
    catch (e) { setError((e as Error).message) }
    setBusy(false)
  }
  const field: React.CSSProperties = { ...inputStyle, width: 'auto' }
  return (
    <div className="pf-in" style={{ maxWidth: '860px' }}>
      <ScreenHeader title="Reviews" aside={<GhostButton onClick={() => router.push('/admin/reviews/photos')}>Guest photos</GhostButton>} />
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center', marginBottom: '16px' }}>
        <select aria-label="Business" value={biz} onChange={(e) => setBiz(e.target.value)} style={{ ...field, maxWidth: '16rem' }}>
          <option value="">All businesses</option>
          {[...new Set(all.map((r) => r.business || NONE))].sort((a, b) => a.localeCompare(b)).map((b) => <option key={b} value={b}>{b === NONE ? 'Business not recorded' : b}</option>)}
        </select>
        <select aria-label="Stars" value={stars} onChange={(e) => setStars(e.target.value)} style={field}>
          <option value="">All stars</option>{[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{n} star{n === 1 ? '' : 's'}</option>)}
        </select>
        <input aria-label="From" type="date" value={from} onChange={(e) => setFrom(e.target.value)} style={field} />
        <input aria-label="To" type="date" value={to} onChange={(e) => setTo(e.target.value)} style={field} />
        {shown.length > 0 && <span style={{ ...small, marginLeft: 'auto' }}>{shown.length} review{shown.length === 1 ? '' : 's'} · {average.toFixed(1)} average</span>}
      </div>
      {error && <p role="alert" style={{ ...small, color: 'var(--pf-alert)', margin: '0 0 12px' }}>{error}</p>}
      {rows === null ? <Skeleton height="260px" /> : shown.length === 0 ? (!error && <EmptyState icon={<Star size={22} strokeWidth={1.75} />} title="No reviews" />) : shown.map((r) => (
        <article key={r.id} className="pf-glass" style={{ ...glass, marginBottom: '10px' }}>
          <div style={{ display: 'flex', gap: '12px', alignItems: 'flex-start', justifyContent: 'space-between' }}>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontFamily: 'var(--font-sans)', fontSize: '14px', fontWeight: 600, color: 'var(--pf-text)' }}>{r.experience || 'Listing not recorded'}</div>
              <div style={{ ...small, marginTop: '2px' }}>{[r.business, r.guest, formatDate(r.at)].filter(Boolean).join(' · ')}</div>
            </div>
            <span role="img" aria-label={`${r.stars} out of 5 stars`} style={{ display: 'flex', gap: '2px', color: 'var(--pf-gold)', flexShrink: 0 }}>
              {[1, 2, 3, 4, 5].map((n) => <Star key={n} size={14} strokeWidth={1.75} fill={n <= r.stars ? 'currentColor' : 'none'} />)}
            </span>
          </div>
          {r.text && <p style={{ fontFamily: 'var(--font-sans)', fontSize: '14px', lineHeight: 1.55, color: 'var(--pf-text)', margin: '10px 0 0', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{r.text}</p>}
          {(r.hidden || r.photos > 0 || canDelete) && (
            <div style={{ display: 'flex', gap: '8px', alignItems: 'center', marginTop: '12px', flexWrap: 'wrap' }}>
              {r.hidden && <Chip tone="neutral">Hidden in the app</Chip>}
              {r.photos > 0 && <Chip tone="neutral">{r.photos} photo{r.photos === 1 ? '' : 's'}</Chip>}
              {canDelete && (asking === r.id ? (
                <span role="alertdialog" aria-label="Delete this review" style={{ display: 'flex', gap: '8px', alignItems: 'center', marginLeft: 'auto' }}>
                  <span style={small}>Delete for good?</span>
                  <GhostButton onClick={() => setAsking('')} disabled={busy}>Keep</GhostButton>
                  <DangerButton solid onClick={() => remove(r.id)} disabled={busy}>{busy ? 'Deleting…' : 'Delete'}</DangerButton>
                </span>
              ) : <span style={{ marginLeft: 'auto' }}><DangerButton onClick={() => { setAsking(r.id); setError('') }}>Delete</DangerButton></span>)}
            </div>
          )}
        </article>
      ))}
    </div>
  )
}
