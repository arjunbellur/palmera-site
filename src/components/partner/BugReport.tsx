'use client'
// "Report a bug" for the partner portal: say what went wrong, attach a
// screenshot (taken here, pasted, or chosen from the device), send. The
// report goes to Palmera's admin (src/lib/bug-reports.ts).
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useTheme } from '@/lib/theme'
import { usePathname } from 'next/navigation'
import { Bug, Camera, ImagePlus, X, Check } from 'lucide-react'
import { adminApi } from '@/lib/admin-client'
import { IconButton, PrimaryButton, GhostButton, fieldStyle } from '@/components/partner/ui'

const STR = {
  en: { open: 'Report a bug', title: 'Report a bug', what: 'What went wrong?', ph: 'What you did, and what happened instead', shot: 'Take a screenshot', pick: 'Choose an image', remove: 'Remove screenshot', send: 'Send', sending: 'Sending…', cancel: 'Cancel', done: 'Sent. Thank you, we are on it.', close: 'Close', shotFail: 'The screenshot did not work. Choose an image instead.', hint: 'Pick this tab when your browser asks.' },
  fr: { open: 'Signaler un bug', title: 'Signaler un bug', what: 'Quel est le problème ?', ph: 'Ce que vous avez fait, et ce qui s’est passé', shot: 'Faire une capture d’écran', pick: 'Choisir une image', remove: 'Retirer la capture', send: 'Envoyer', sending: 'Envoi…', cancel: 'Annuler', done: 'Envoyé. Merci, nous nous en occupons.', close: 'Fermer', shotFail: 'La capture n’a pas fonctionné. Choisissez plutôt une image.', hint: 'Choisissez cet onglet quand le navigateur le demande.' },
}
const MAX_W = 1600

/** Draw a video frame or an image to a JPEG data URL, at most 1600 px wide. */
function toJpeg(src: HTMLVideoElement | HTMLImageElement, w: number, h: number): string {
  const k = Math.min(1, MAX_W / w)
  const c = document.createElement('canvas'); c.width = Math.round(w * k); c.height = Math.round(h * k)
  c.getContext('2d')!.drawImage(src, 0, 0, c.width, c.height)
  return c.toDataURL('image/jpeg', 0.8)
}
const fileToJpeg = (file: Blob) => new Promise<string>((ok, bad) => {
  const url = URL.createObjectURL(file); const img = new Image()
  img.onload = () => { try { ok(toJpeg(img, img.naturalWidth, img.naturalHeight)) } catch (e) { bad(e) } URL.revokeObjectURL(url) }
  img.onerror = () => { URL.revokeObjectURL(url); bad(new Error('image')) }
  img.src = url
})

export default function BugReport({ locale, companyId, role, variant }: { locale: 'fr' | 'en'; companyId?: string; role?: string; variant: 'row' | 'icon' }) {
  const { theme } = useTheme()
  const S = STR[locale]
  const pathname = usePathname()
  const [open, setOpen] = useState(false)
  const [hidden, setHidden] = useState(false)   // out of the way while the screen is captured
  const [text, setText] = useState('')
  const [shot, setShot] = useState('')
  const [busy, setBusy] = useState(false)
  const [sent, setSent] = useState(false)
  const [error, setError] = useState('')
  const [canCapture, setCanCapture] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)
  const page = useRef('')

  useEffect(() => { setCanCapture(!!navigator.mediaDevices?.getDisplayMedia && !/Android|iPhone|iPad/i.test(navigator.userAgent)) }, [])
  useEffect(() => {
    if (!open) return
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape' && !busy) setOpen(false) }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [open, busy])

  const start = () => { page.current = pathname + window.location.search; setSent(false); setError(''); setOpen(true) }
  const close = () => { setOpen(false); if (sent) { setText(''); setShot('') } }

  const capture = async () => {
    setError(''); setHidden(true)
    let stream: MediaStream | null = null
    try {
      stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false, preferCurrentTab: true } as DisplayMediaStreamOptions)
      const video = document.createElement('video'); video.srcObject = stream; video.muted = true
      await video.play()
      await new Promise((r) => setTimeout(r, 400))   // the browser's own prompt is gone, the page has painted
      setShot(toJpeg(video, video.videoWidth, video.videoHeight))
    } catch (e) {
      if ((e as Error)?.name !== 'NotAllowedError') setError(S.shotFail)   // NotAllowed = they cancelled
    }
    stream?.getTracks().forEach((t) => t.stop())
    setHidden(false)
  }
  const pick = async (file?: Blob | null) => {
    if (!file) return
    setError('')
    try { setShot(await fileToJpeg(file)) } catch { setError(S.shotFail) }
  }
  const send = async () => {
    setBusy(true); setError('')
    try {
      await adminApi('POST', '/api/partner/bug', { text, screenshot: shot || null, page: page.current, companyId: companyId || null, role: role || '', locale, device: navigator.userAgent, screen: `${window.innerWidth}x${window.innerHeight}` })
      setSent(true)
    } catch (e) { setError((e as Error).message) }
    setBusy(false)
  }

  return (
    <>
      {variant === 'icon'
        ? <IconButton onClick={start} label={S.open}><Bug size={16} strokeWidth={1.75} /></IconButton>
        : (
          <button type="button" onClick={start} style={{ display: 'flex', alignItems: 'center', gap: '10px', width: '100%', minHeight: '40px', padding: '0 12px', borderRadius: '10px', border: '1px solid var(--pf-border)', background: 'transparent', color: 'var(--pf-muted)', fontFamily: 'var(--font-sans)', fontSize: '13px', cursor: 'pointer' }}>
            <Bug size={15} strokeWidth={1.75} />{S.open}
          </button>
        )}

      {/* Outside the header and sidebar: their blur would trap it inside them. */}
      {open && !hidden && createPortal(
        <div data-theme={theme} role="dialog" aria-modal="true" aria-label={S.title} onClick={() => { if (!busy) close() }}
          style={{ position: 'fixed', inset: 0, zIndex: 200, background: 'rgba(0,0,0,0.5)', display: 'grid', placeItems: 'center', padding: '16px' }}>
          <div className="pf-glass" onClick={(e) => e.stopPropagation()} onPaste={(e) => { const f = [...e.clipboardData.files].find((x) => x.type.startsWith('image/')); if (f) { e.preventDefault(); void pick(f) } }}
            style={{ width: 'min(480px, 100%)', maxHeight: 'calc(100vh - 32px)', overflowY: 'auto', borderRadius: '18px', padding: '20px', background: 'var(--pf-bg)' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '14px' }}>
              <h2 style={{ fontFamily: 'var(--font-display)', fontSize: '17px', fontWeight: 600, color: 'var(--pf-text)', margin: 0 }}>{S.title}</h2>
              <IconButton onClick={close} label={S.close}><X size={16} strokeWidth={1.75} /></IconButton>
            </div>

            {sent ? (
              <div style={{ textAlign: 'center', padding: '18px 0 6px' }}>
                <div style={{ width: '44px', height: '44px', borderRadius: '50%', margin: '0 auto 12px', display: 'grid', placeItems: 'center', background: 'rgba(120,170,130,0.16)', color: 'var(--pf-green, #7fae8a)' }}><Check size={22} strokeWidth={2} /></div>
                <p style={{ fontFamily: 'var(--font-sans)', fontSize: '14px', color: 'var(--pf-text)', margin: '0 0 16px' }}>{S.done}</p>
                <PrimaryButton onClick={close}>{S.close}</PrimaryButton>
              </div>
            ) : (
              <>
                <textarea autoFocus aria-label={S.what} placeholder={S.ph} maxLength={2000} value={text} onChange={(e) => setText(e.target.value)}
                  style={{ ...fieldStyle, height: '108px', resize: 'vertical', padding: '11px 12px', fontSize: '14px' }} />

                {shot ? (
                  <div style={{ position: 'relative', marginTop: '12px' }}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={shot} alt="" style={{ display: 'block', width: '100%', maxHeight: '220px', objectFit: 'contain', borderRadius: '12px', border: '1px solid var(--pf-border)', background: 'rgba(0,0,0,0.2)' }} />
                    <span style={{ position: 'absolute', top: '8px', right: '8px', background: 'var(--pf-bg)', borderRadius: '10px' }}><IconButton onClick={() => setShot('')} label={S.remove}><X size={15} strokeWidth={1.75} /></IconButton></span>
                  </div>
                ) : (
                  <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '12px' }}>
                    {canCapture && <GhostButton onClick={capture}><span style={{ display: 'inline-flex', alignItems: 'center', gap: '7px' }}><Camera size={14} strokeWidth={1.75} />{S.shot}</span></GhostButton>}
                    <GhostButton onClick={() => fileRef.current?.click()}><span style={{ display: 'inline-flex', alignItems: 'center', gap: '7px' }}><ImagePlus size={14} strokeWidth={1.75} />{S.pick}</span></GhostButton>
                    <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = '' }} />
                  </div>
                )}
                {canCapture && !shot && <p style={{ fontFamily: 'var(--font-sans)', fontSize: '12px', color: 'var(--pf-faint)', margin: '8px 0 0' }}>{S.hint}</p>}
                {error && <p role="alert" style={{ fontFamily: 'var(--font-sans)', fontSize: '12.5px', color: 'var(--pf-alert)', margin: '10px 0 0' }}>{error}</p>}

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '18px' }}>
                  <GhostButton onClick={close} disabled={busy}>{S.cancel}</GhostButton>
                  <PrimaryButton onClick={send} disabled={busy || text.trim().length < 5}>{busy ? S.sending : S.send}</PrimaryButton>
                </div>
              </>
            )}
          </div>
        </div>, document.body)}
    </>
  )
}
