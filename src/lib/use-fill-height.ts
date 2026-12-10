'use client'
import { useEffect, useRef, useState } from 'react'

/** Height that makes an element end at the bottom of the window, so a screen
 *  reads as one composed board instead of a page to scroll. Below `minWidth`
 *  (phones, narrow windows) or under `min` pixels it returns null and the
 *  content flows normally. */
export function useFillHeight<T extends HTMLElement>({ bottom = 28, min = 540, minWidth = 1024 } = {}) {
  const ref = useRef<T>(null)
  const [height, setHeight] = useState<number | null>(null)
  useEffect(() => {
    const calc = () => {
      const el = ref.current
      if (!el) return
      if (window.innerWidth < minWidth) { setHeight(null); return }
      const top = el.getBoundingClientRect().top + window.scrollY
      const h = Math.round(window.innerHeight - top - bottom)
      setHeight(h >= min ? h : null)
    }
    calc()
    window.addEventListener('resize', calc)
    // Something above (a banner) can arrive late and push the board down.
    const ro = new ResizeObserver(calc)
    if (ref.current?.parentElement) ro.observe(ref.current.parentElement)
    return () => { window.removeEventListener('resize', calc); ro.disconnect() }
  }, [bottom, min, minWidth])
  return [ref, height] as const
}
