'use client'
// "View layout": the table plan of an event, full screen, from the step where
// guests pick a ticket or a table (Jordan, Dec 29 #111). Pinch, double tap,
// the wheel or the buttons zoom; drag to move.
import { useEffect, useLayoutEffect, useRef, useState } from 'react'

const T = {
  fr: { open: 'Voir le plan', close: 'Fermer', more: 'Agrandir', less: 'Réduire', alt: 'Plan des tables', bad: 'Le plan ne s’affiche pas. Réessayez.' },
  en: { open: 'View layout', close: 'Close', more: 'Zoom in', less: 'Zoom out', alt: 'Table plan', bad: 'The layout did not load. Try again.' },
}
const MAX = 5
const round: React.CSSProperties = { width: '3rem', height: '3rem', borderRadius: '50%', border: '1px solid rgba(245,232,210,0.5)', background: '#14244C', color: '#F5E8D2', fontSize: '1.375rem', lineHeight: 1, cursor: 'pointer', padding: 0 }

export default function TablePlan({ url, locale, light = false }: { url: string; locale: 'fr' | 'en'; /** On the dark page, not on the cream card. */ light?: boolean }) {
  const s = T[locale]
  const [open, setOpen] = useState(false)
  const [bad, setBad] = useState(false)
  const [zoom, setZoom] = useState(1)
  const dialog = useRef<HTMLDialogElement>(null), box = useRef<HTMLDivElement>(null)
  const now = useRef(1)
  /** The spot of the plan to keep under the finger while it grows. */
  const keep = useRef<{ x: number; y: number; atX: number; atY: number } | null>(null)

  const to = (next: number, clientX?: number, clientY?: number) => {
    const el = box.current
    const z = Math.min(MAX, Math.max(1, next))
    if (!el || z === now.current) return
    const r = el.getBoundingClientRect(), atX = (clientX ?? r.left + r.width / 2) - r.left, atY = (clientY ?? r.top + r.height / 2) - r.top
    keep.current = { x: (el.scrollLeft + atX) / now.current, y: (el.scrollTop + atY) / now.current, atX, atY }
    now.current = z; setZoom(z)
  }
  useLayoutEffect(() => {
    const el = box.current, k = keep.current
    if (el && k) { el.scrollLeft = k.x * zoom - k.atX; el.scrollTop = k.y * zoom - k.atY; keep.current = null }
  }, [zoom])

  useEffect(() => {
    if (!open) return
    const d = dialog.current, el = box.current
    if (!d || !el) return
    now.current = 1; setZoom(1); setBad(false)
    if (!d.open) d.showModal()
    const was = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    // Not passive: the page itself must not zoom under the plan.
    let from: { gap: number; zoom: number } | null = null
    const gap = (t: TouchList) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY)
    const start = (e: TouchEvent) => { if (e.touches.length === 2) from = { gap: gap(e.touches) || 1, zoom: now.current } }
    const move = (e: TouchEvent) => { if (e.touches.length !== 2 || !from) return; e.preventDefault(); to(from.zoom * gap(e.touches) / from.gap, (e.touches[0].clientX + e.touches[1].clientX) / 2, (e.touches[0].clientY + e.touches[1].clientY) / 2) }
    let tap = { at: 0, x: 0, y: 0 }
    const end = (e: TouchEvent) => {
      const pinched = !!from, t = e.changedTouches[0]
      if (e.touches.length < 2) from = null
      if (e.touches.length || pinched || !t) return
      const twice = e.timeStamp - tap.at < 320 && Math.hypot(t.clientX - tap.x, t.clientY - tap.y) < 28
      tap = twice ? { at: 0, x: 0, y: 0 } : { at: e.timeStamp, x: t.clientX, y: t.clientY }
      if (twice) { e.preventDefault(); to(now.current > 1.05 ? 1 : 2.5, t.clientX, t.clientY) }
    }
    const wheel = (e: WheelEvent) => { e.preventDefault(); to(now.current * Math.exp(-e.deltaY / 300), e.clientX, e.clientY) }
    el.addEventListener('touchstart', start, { passive: true }); el.addEventListener('touchmove', move, { passive: false }); el.addEventListener('touchend', end); el.addEventListener('wheel', wheel, { passive: false })
    return () => { document.body.style.overflow = was; el.removeEventListener('touchstart', start); el.removeEventListener('touchmove', move); el.removeEventListener('touchend', end); el.removeEventListener('wheel', wheel) }
  }, [open])

  // A finger scrolls by itself; a mouse drags.
  const drag = useRef<{ x: number; y: number; left: number; top: number } | null>(null)
  const down = (e: React.PointerEvent) => { const el = box.current; if (e.pointerType !== 'mouse' || !el) return; e.preventDefault(); drag.current = { x: e.clientX, y: e.clientY, left: el.scrollLeft, top: el.scrollTop }; el.setPointerCapture(e.pointerId) }
  const pull = (e: React.PointerEvent) => { const el = box.current, d = drag.current; if (!el || !d) return; el.scrollLeft = d.left - (e.clientX - d.x); el.scrollTop = d.top - (e.clientY - d.y) }

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} style={{ justifySelf: 'start', fontFamily: 'var(--font-sans)', fontSize: '1rem', fontWeight: 600, background: 'transparent', color: light ? '#F5E8D2' : '#14244C', border: `1px solid ${light ? 'rgba(245,232,210,0.5)' : '#14244C'}`, borderRadius: '0.625rem', padding: '0.75rem 1.125rem', cursor: 'pointer' }}>{s.open}</button>
      {open && (
        <dialog ref={dialog} aria-label={s.alt} onClose={() => setOpen(false)} style={{ position: 'fixed', inset: 0, width: '100vw', height: '100dvh', maxWidth: 'none', maxHeight: 'none', margin: 0, padding: 0, border: 'none', background: '#0A1328', overflow: 'hidden' }}>
          <div ref={box} onPointerDown={down} onPointerMove={pull} onPointerUp={() => { drag.current = null }} onPointerCancel={() => { drag.current = null }} onDoubleClick={(e) => to(now.current > 1.05 ? 1 : 2.5, e.clientX, e.clientY)}
            style={{ position: 'absolute', inset: 0, overflow: 'auto', overscrollBehavior: 'contain', scrollbarWidth: 'none', touchAction: 'pan-x pan-y', cursor: zoom > 1 ? 'grab' : 'zoom-in' }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={url} alt={s.alt} draggable={false} onError={() => setBad(true)} style={{ display: 'block', width: `${zoom * 100}%`, height: `${zoom * 100}%`, maxWidth: 'none', objectFit: 'contain', userSelect: 'none' }} />
          </div>
          {bad && <p role="alert" style={{ position: 'absolute', inset: 'auto 1rem 50%', textAlign: 'center', fontFamily: 'var(--font-sans)', fontSize: '1rem', color: '#F5E8D2', margin: 0 }}>{s.bad}</p>}
          <button type="button" autoFocus aria-label={s.close} onClick={() => dialog.current?.close()} style={{ ...round, position: 'absolute', top: 'calc(env(safe-area-inset-top) + 1rem)', right: '1rem' }}>✕</button>
          <div style={{ position: 'absolute', right: '1rem', bottom: 'calc(env(safe-area-inset-bottom) + 1rem)', display: 'flex', gap: '0.625rem' }}>
            <button type="button" aria-label={s.less} disabled={zoom <= 1} onClick={() => to(now.current / 1.6)} style={{ ...round, opacity: zoom <= 1 ? 0.45 : 1 }}>−</button>
            <button type="button" aria-label={s.more} disabled={zoom >= MAX} onClick={() => to(now.current * 1.6)} style={{ ...round, opacity: zoom >= MAX ? 0.45 : 1 }}>+</button>
          </div>
        </dialog>
      )}
    </>
  )
}
