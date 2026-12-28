'use client'
import { useEffect, useRef } from 'react'
import { useTranslations } from 'next-intl'
import { StoreBadges } from './AppStoreBadge'

// Cloudinary delivery. f_auto lets Cloudinary serve the lightest codec each
// browser supports and q_auto compresses aggressively; w_1280 caps the size so
// the clip starts fast on cellular — all of which make iOS Safari far more
// willing to autoplay it. so_0 grabs the first frame as a poster.
const CLOUD = 'https://res.cloudinary.com/dgthehvgs/video/upload'
const VIDEO_ID = 'v1781892852/palmera-hero'
const VIDEO_SRC = `${CLOUD}/f_auto,q_auto,w_1280/${VIDEO_ID}.mp4`
const POSTER_SRC = `${CLOUD}/so_0,f_auto,q_auto,w_1280/${VIDEO_ID}.jpg`

export default function Hero() {
  const videoRef = useRef<HTMLVideoElement>(null)
  const t = useTranslations('hero')

  // iOS Safari only autoplays a video it sees as muted+inline at the DOM-property
  // level. React's JSX `muted` prop is unreliable, so force it here and kick off play.
  useEffect(() => {
    const v = videoRef.current
    if (!v) return
    // Reduced motion: the first frame, still.
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) { v.autoplay = false; v.pause(); return }
    v.muted = true
    v.defaultMuted = true
    const tryPlay = () => { v.play().catch(() => {}) }
    tryPlay()
    v.addEventListener('canplay', tryPlay, { once: true })

    // Fallback: if iOS still blocks autoplay (e.g. Low Power Mode), start on the
    // first user gesture so the poster/tap-to-play overlay clears itself.
    const onGesture = () => tryPlay()
    window.addEventListener('touchstart', onGesture, { once: true, passive: true })
    window.addEventListener('scroll', onGesture, { once: true, passive: true })
    return () => {
      v.removeEventListener('canplay', tryPlay)
      window.removeEventListener('touchstart', onGesture)
      window.removeEventListener('scroll', onGesture)
    }
  }, [])

  return (
    <section id="hero" style={{ position: 'relative', height: '100svh', minHeight: '37.5rem', overflow: 'hidden' }}>
      <video ref={videoRef} autoPlay muted loop playsInline preload="auto" poster={POSTER_SRC}
        style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', zIndex: 0 }}>
        <source src={VIDEO_SRC} type="video/mp4" />
      </video>
      <div style={{ position: 'absolute', inset: 0, zIndex: 1, background: 'linear-gradient(to bottom, rgba(4,4,4,0.15) 0%, rgba(4,4,4,0.45) 70%, rgba(4,4,4,0.82) 100%)' }} />
      <div className="site-container hero-in">
        <h1 style={{ fontFamily: 'var(--font-display)', fontSize: 'clamp(4.5rem,12vw,11rem)', fontWeight: 400, lineHeight: 1, letterSpacing: '0.01em', textTransform: 'uppercase', color: '#F5E8D2', margin: 0 }}>Palmera</h1>
        <div className="hero-foot">
          <p style={{ fontFamily: 'var(--font-mono)', fontSize: 'clamp(0.8125rem,1.1vw,0.9375rem)', letterSpacing: '0.1em', textTransform: 'uppercase', color: '#F5E8D2', margin: 0, lineHeight: 1.7, fontWeight: 500, maxWidth: '34rem', textWrap: 'balance' }}>
            {t('tagline')}<br />{t('subtitle')}
          </p>
          <StoreBadges variant="glass" />
        </div>
      </div>
      <style>{`
        .hero-in { position: relative; z-index: 2; height: 100%; display: flex; flex-direction: column; justify-content: space-between; padding-top: 5.5rem; padding-bottom: clamp(2rem,3.5vw,3rem); }
        .hero-foot { display: flex; align-items: flex-end; justify-content: space-between; gap: 1.5rem 2rem; }
        @media (max-width: 900px) { .hero-foot { flex-direction: column; align-items: flex-start; } }
      `}</style>
    </section>
  )
}
