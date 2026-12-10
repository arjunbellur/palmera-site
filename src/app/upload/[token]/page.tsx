'use client'
// Upload link page: the person drops photos or PDFs here and the assistant
// they are chatting with picks them up (see src/lib/upload-links.ts).
// No login; the link carries a token. One job on the screen: add files.
import { use, useEffect, useRef, useState } from 'react'
import { shrinkImage } from '@/lib/shrink-image'

interface FileRow { url: string; kind: 'image' | 'pdf'; name: string }
type Link = { note: string; files: FileRow[]; max: number }

export default function UploadPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params)
  const api = `/api/upload/${token}`
  const [link, setLink] = useState<Link | null>(null)
  const [gone, setGone] = useState('')
  const [busy, setBusy] = useState<{ done: number; total: number } | null>(null)
  const [error, setError] = useState('')
  const [over, setOver] = useState(false)
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => {
    fetch(api).then(async (r) => {
      const j = await r.json().catch(() => null)
      if (j?.ok) setLink(j.link); else setGone(j?.error || 'This link is not valid.')
    }).catch(() => setGone('Could not load. Check your connection and reload.'))
  }, [api])

  const add = async (list: FileList | File[] | null) => {
    const files = Array.from(list ?? [])
    if (!files.length || busy) return
    setError(''); setBusy({ done: 0, total: files.length })
    const failed: string[] = []
    for (let i = 0; i < files.length; i++) {
      const f = files[i]
      try {
        const body = new FormData()
        body.append('name', f.name)
        body.append('file', f.type === 'application/pdf' ? f : await shrinkImage(f, { keepAlpha: f.type === 'image/png' }), f.name)
        const r = await fetch(api, { method: 'POST', body })
        const j = await r.json().catch(() => null)
        if (j?.ok) setLink(j.link); else failed.push(`${f.name}: ${j?.error || (r.status === 413 ? 'too large (4 MB at most)' : 'not added')}`)
      } catch { failed.push(`${f.name}: not added`) }
      setBusy({ done: i + 1, total: files.length })
    }
    setBusy(null)
    if (failed.length) setError(failed.join('\n'))
    if (input.current) input.current.value = ''
  }

  const ink = '#f3ede3', faint = 'rgba(243,237,227,0.55)', line = 'rgba(255,255,255,0.12)', gold = '#be9a56'
  const count = link?.files.length ?? 0
  return (
    <main style={{ minHeight: '100dvh', background: '#0b0c10', color: ink, fontFamily: 'var(--font-display), system-ui, sans-serif', display: 'flex', justifyContent: 'center', padding: '48px 20px' }}>
      <div style={{ width: '100%', maxWidth: 560 }}>
        <div style={{ fontSize: 13, color: gold, letterSpacing: '0.04em', marginBottom: 18 }}>Palmera</div>
        {gone ? <h1 style={{ fontSize: 26, fontWeight: 600, margin: 0 }}>{gone}</h1> : !link ? <p style={{ color: faint }}>Loading…</p> : (
          <>
            <h1 style={{ fontSize: 28, fontWeight: 600, margin: '0 0 6px', letterSpacing: '-0.01em' }}>Add your files</h1>
            <p style={{ color: faint, fontSize: 14, margin: '0 0 22px' }}>{link.note || 'Photos, logos or a PDF menu.'}</p>
            <button type="button" onClick={() => input.current?.click()} disabled={!!busy || count >= link.max}
              onDragOver={(e) => { e.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)}
              onDrop={(e) => { e.preventDefault(); setOver(false); add(e.dataTransfer.files) }}
              style={{ width: '100%', minHeight: 168, borderRadius: 18, border: `1.5px dashed ${over ? gold : line}`, background: over ? 'rgba(190,154,86,0.08)' : 'rgba(255,255,255,0.03)', color: ink, cursor: busy ? 'default' : 'pointer', fontFamily: 'inherit', fontSize: 16, fontWeight: 500, transition: 'background 150ms ease, border-color 150ms ease' }}>
              {busy ? `Adding ${Math.min(busy.done + 1, busy.total)} of ${busy.total}…` : 'Choose files, or drop them here'}
              <div style={{ color: faint, fontSize: 12.5, fontWeight: 400, marginTop: 6 }}>JPEG, PNG, WebP or PDF. Up to 4 MB each.</div>
            </button>
            <input ref={input} type="file" multiple accept="image/jpeg,image/png,image/webp,application/pdf" hidden onChange={(e) => add(e.target.files)} />
            {error && <p role="alert" style={{ color: '#ff8a7a', fontSize: 13, whiteSpace: 'pre-line', margin: '12px 0 0' }}>{error}</p>}
            {count > 0 && (
              <>
                <div aria-live="polite" style={{ margin: '26px 0 10px', fontSize: 14 }}>
                  <span style={{ color: '#7ad39a' }}>✓</span> {count} file{count > 1 ? 's' : ''} added. <span style={{ color: faint }}>Go back to the chat and say they are in.</span>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(96px, 1fr))', gap: 10 }}>
                  {link.files.map((f) => (
                    <div key={f.url} title={f.name} style={{ aspectRatio: '1', borderRadius: 12, overflow: 'hidden', border: `1px solid ${line}`, background: 'rgba(255,255,255,0.04)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 12, color: faint, padding: f.kind === 'pdf' ? 8 : 0, textAlign: 'center', wordBreak: 'break-word' }}>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      {f.kind === 'image' ? <img src={f.url} alt={f.name} style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : <span>PDF<br />{f.name}</span>}
                    </div>
                  ))}
                </div>
              </>
            )}
          </>
        )}
      </div>
    </main>
  )
}
