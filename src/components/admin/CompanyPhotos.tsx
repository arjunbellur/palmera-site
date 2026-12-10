'use client'
// Admin: a business's logo, cover and gallery, set on its behalf. Three
// slots you can see at a glance; tap an empty one to add, the × to remove.
import { useRef, useState } from 'react'
import { ImagePlus, X } from 'lucide-react'
import { auth } from '@/lib/firebase'
import { adminApi } from '@/lib/admin-client'
import { shrinkImage } from '@/lib/shrink-image'
import { Spinner } from '@/components/partner/ui'

type Slot = 'logo' | 'cover' | 'gallery'
interface Media { logo: string | null; heroPhoto: string | null; gallery: string[] }
const GALLERY_MAX = 12
const label = { fontFamily: 'var(--font-display)', fontSize: '13px', fontWeight: 500, color: 'var(--pf-muted)', margin: '0 0 8px' } as const

function Tile({ url, busy, onPick, onRemove, name, width, ratio, contain }: {
  url: string | null; busy: boolean; onPick: () => void; onRemove?: () => void; name: string; width: string; ratio: string; contain?: boolean
}) {
  return (
    <div style={{ position: 'relative', width, aspectRatio: ratio, flexShrink: 0 }}>
      <button type="button" onClick={onPick} disabled={busy} aria-label={url ? `Replace ${name}` : `Add ${name}`} className="pf-row"
        style={{ width: '100%', height: '100%', padding: 0, borderRadius: '14px', overflow: 'hidden', cursor: busy ? 'default' : 'pointer', display: 'grid', placeItems: 'center',
          border: url ? '1px solid var(--pf-border)' : '1px dashed var(--pf-border-strong)', background: url ? 'var(--pf-card-solid)' : 'transparent', color: 'var(--pf-faint)' }}>
        {busy ? <Spinner />
          // eslint-disable-next-line @next/next/no-img-element
          : url ? <img src={url} alt={name} loading="lazy" decoding="async" style={{ width: '100%', height: '100%', objectFit: contain ? 'contain' : 'cover', display: 'block' }} />
          : <ImagePlus size={20} strokeWidth={1.6} />}
      </button>
      {url && onRemove && !busy && (
        <button type="button" onClick={onRemove} aria-label={`Remove ${name}`}
          style={{ position: 'absolute', top: '-8px', right: '-8px', width: '26px', height: '26px', borderRadius: '50%', border: '1px solid var(--pf-border-strong)', background: 'var(--pf-card-solid)', color: 'var(--pf-text)', cursor: 'pointer', display: 'grid', placeItems: 'center', padding: 0 }}>
          <X size={13} strokeWidth={2} />
        </button>
      )}
    </div>
  )
}

export default function CompanyPhotos({ companyId, initial, onChange }: { companyId: string; initial: Media; onChange?: (m: Media) => void }) {
  const [media, setMedia] = useState<Media>({ logo: initial.logo ?? null, heroPhoto: initial.heroPhoto ?? null, gallery: initial.gallery ?? [] })
  const [busy, setBusy] = useState<Slot | null>(null)
  const [error, setError] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const target = useRef<Slot>('logo')

  const apply = (r: Media) => { const m = { logo: r.logo ?? null, heroPhoto: r.heroPhoto ?? null, gallery: r.gallery ?? [] }; setMedia(m); onChange?.(m) }
  const pick = (slot: Slot) => { target.current = slot; if (input.current) { input.current.multiple = slot === 'gallery'; input.current.click() } }

  const upload = async (list: FileList | null) => {
    const slot = target.current
    const room = slot === 'gallery' ? Math.max(0, GALLERY_MAX - media.gallery.length) : 1
    const files = Array.from(list ?? []).filter((f) => f.type.startsWith('image/')).slice(0, room)
    if (!files.length) return
    setError(''); setBusy(slot)
    try {
      for (const f of files) {
        const body = new FormData()
        body.append('companyId', companyId); body.append('slot', slot)
        body.append('file', await shrinkImage(f, slot === 'logo' ? { max: 1024, keepAlpha: true } : {}), f.name)
        const token = await auth.currentUser?.getIdToken()
        const res = await fetch('/api/admin/partners/media', { method: 'POST', headers: { authorization: `Bearer ${token ?? ''}` }, body })
        const d = await res.json().catch(() => null)
        if (!res.ok || !d?.ok) throw new Error(d?.error || 'The photo could not be added. Please try again.')
        apply(d)
      }
    } catch (e) { setError((e as Error).message) }
    setBusy(null)
    if (input.current) input.current.value = ''
  }

  const remove = async (patch: Partial<Media>) => {
    setError('')
    try { apply(await adminApi<Media>('POST', '/api/admin/partners', { action: 'company_media', companyId, ...patch })) }
    catch (e) { setError((e as Error).message) }
  }

  return (
    <div>
      <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(e) => upload(e.target.files)} />
      <div style={{ display: 'flex', gap: '22px', flexWrap: 'wrap', alignItems: 'flex-start' }}>
        <div>
          <p style={label}>Logo</p>
          <Tile name="logo" url={media.logo} busy={busy === 'logo'} width="104px" ratio="1 / 1" contain onPick={() => pick('logo')} onRemove={() => remove({ logo: null })} />
        </div>
        <div>
          <p style={label}>Cover</p>
          <Tile name="cover photo" url={media.heroPhoto} busy={busy === 'cover'} width="185px" ratio="16 / 9" onPick={() => pick('cover')} onRemove={() => remove({ heroPhoto: null })} />
        </div>
        <div style={{ flex: '1 1 260px', minWidth: 0 }}>
          <p style={label}>Gallery <span style={{ color: 'var(--pf-faint)', fontWeight: 400 }}>{media.gallery.length} of {GALLERY_MAX}</span></p>
          <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap' }}>
            {media.gallery.map((u, i) => (
              <Tile key={u} name={`gallery photo ${i + 1}`} url={u} busy={false} width="104px" ratio="1 / 1" onPick={() => window.open(u, '_blank', 'noopener')} onRemove={() => remove({ gallery: media.gallery.filter((g) => g !== u) })} />
            ))}
            {media.gallery.length < GALLERY_MAX && <Tile name="gallery photo" url={null} busy={busy === 'gallery'} width="104px" ratio="1 / 1" onPick={() => pick('gallery')} />}
          </div>
        </div>
      </div>
      {error && <p role="alert" style={{ fontFamily: 'var(--font-sans)', fontSize: '12.5px', color: 'var(--pf-alert)', margin: '12px 0 0' }}>{error}</p>}
    </div>
  )
}
