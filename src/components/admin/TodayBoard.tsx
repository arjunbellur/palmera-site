'use client'
// Today: one board that fits the window. The eye gets an order to follow:
// first what needs you (the largest block), then four numbers, then what
// just happened, quiet, on the right. Cards are neutral; colour is kept for
// meaning: red for urgent or falling, green for rising.
import Link from 'next/link'
import type { ReactNode } from 'react'
import { Check, ChevronRight, RefreshCw } from 'lucide-react'
import { Chip, Skeleton } from '@/components/partner/ui'
import { useFillHeight } from '@/lib/use-fill-height'

export interface TodayAction { n: number; label: string; sub?: string; href: string; urgent?: boolean }
export interface TodayActivity {
  icon: ReactNode; title: string; detail: string; when: Date; avatar?: string | null
  chip?: { label: string; tone: 'gold' | 'green' | 'alert' | 'neutral' }; amount?: string
}
/** `delta` is the change against the same stretch before, in percent: the
 *  one place colour speaks (green up, red down). Leave it out when there is
 *  nothing to compare with. */
export interface TodayStat { label: string; value: string; unit?: string; sub?: string; spark?: number[]; delta?: number; href?: string }

const display = 'var(--font-display)'
const mono = 'var(--font-sans)'
const card = { borderRadius: '18px', minWidth: 0 } as const
const cardTitle = { fontFamily: display, fontSize: '13px', fontWeight: 500, color: 'var(--pf-muted)', margin: 0 } as const

function Spark({ data, tone }: { data: number[]; tone: string }) {
  const max = Math.max(...data, 1)
  return (
    <span aria-hidden style={{ display: 'flex', alignItems: 'flex-end', gap: '3px', height: '24px' }}>
      {data.map((v, i) => <span key={i} style={{ width: '4px', borderRadius: '2px', height: `${Math.max((v / max) * 100, 10)}%`, background: i === data.length - 1 ? tone : 'var(--pf-border-strong)' }} />)}
    </span>
  )
}

function Stat({ s }: { s: TodayStat }) {
  const d = s.delta
  const tone = d === undefined || d === 0 ? 'var(--pf-muted)' : d > 0 ? 'var(--pf-success)' : 'var(--pf-alert)'
  const body = (
    <>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
        <div style={{ ...cardTitle, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{s.label}</div>
        {d !== undefined && d !== 0 && <span aria-label={`${d > 0 ? 'up' : 'down'} ${Math.abs(d)} percent`} style={{ fontFamily: mono, fontSize: '11px', fontWeight: 600, color: tone, background: d > 0 ? 'var(--pf-green-soft)' : 'var(--pf-alert-soft)', padding: '2px 7px', borderRadius: '999px', whiteSpace: 'nowrap', flexShrink: 0 }}>{d > 0 ? '▲' : '▼'} {Math.abs(d)}%</span>}
      </div>
      <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: '10px', marginTop: '8px' }}>
        <span style={{ display: 'inline-flex', alignItems: 'baseline', gap: '5px', minWidth: 0 }}>
          <span style={{ fontFamily: display, fontSize: '28px', fontWeight: 600, letterSpacing: '-0.02em', lineHeight: 1, color: 'var(--pf-head)', whiteSpace: 'nowrap' }}>{s.value}</span>
          {s.unit && <span style={{ fontFamily: mono, fontSize: '11px', color: 'var(--pf-faint)' }}>{s.unit}</span>}
        </span>
        {s.spark && <Spark data={s.spark} tone={tone} />}
      </div>
      {s.sub && <div style={{ fontFamily: mono, fontSize: '11px', lineHeight: 1.45, color: 'var(--pf-faint)', marginTop: '9px' }}>{s.sub}</div>}
    </>
  )
  const style = { ...card, padding: '16px 18px', display: 'block', textDecoration: 'none' }
  return s.href ? <Link href={s.href} className="pf-glass" style={style}>{body}</Link> : <div className="pf-glass" style={style}>{body}</div>
}

const ago = (d: Date) => {
  const s = Math.floor((Date.now() - d.getTime()) / 1000)
  if (s < 60) return 'now'
  if (s < 3600) return `${Math.floor(s / 60)}m`
  if (s < 86400) return `${Math.floor(s / 3600)}h`
  return `${Math.floor(s / 86400)}d`
}

export default function TodayBoard({ actions, stats, activity, mail, onRefresh }: {
  actions: TodayAction[]; stats: TodayStat[]; activity: TodayActivity[] | null
  mail: { sent: number; failed: number } | null; onRefresh: () => void
}) {
  const [ref, height] = useFillHeight<HTMLDivElement>()
  const fit = height !== null
  const total = actions.reduce((s, a) => s + a.n, 0)
  const urgent = actions.some((a) => a.urgent)
  const date = new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })

  return (
    <div className="pf-in">
      <header style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: '14px', marginBottom: '18px', flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: '12px', flexWrap: 'wrap' }}>
          <h1 style={{ fontFamily: display, color: 'var(--pf-head)', fontSize: 'clamp(1.5rem, 2.6vw, 1.875rem)', fontWeight: 600, letterSpacing: '-0.01em', lineHeight: 1.15, margin: 0 }}>Today</h1>
          <span style={{ fontFamily: display, fontSize: '14px', color: 'var(--pf-faint)' }}>{date}</span>
        </div>
        <Chip tone="green">● Live</Chip>
      </header>

      <div ref={ref} className="pf-today" style={{ display: 'grid', gap: '14px', height: fit ? `${height}px` : undefined, gridTemplateColumns: fit ? 'minmax(0, 1.5fr) minmax(0, 1fr)' : 'minmax(0, 1fr)', gridTemplateRows: fit ? 'minmax(0, 1fr) auto' : undefined }}>
          {/* 1 — what needs you. Red only where something is urgent. */}
          <section aria-label="Needs you" className="pf-glass" style={{ ...card, ...(fit ? { gridColumn: 1, gridRow: 1 } : {}), minHeight: 0, display: 'flex', flexDirection: 'column', padding: '20px 20px 10px' }}>
            {total > 0 ? (
              <>
                <div style={{ display: 'flex', alignItems: 'baseline', gap: '12px', padding: '0 4px 14px' }}>
                  <span style={{ fontFamily: display, fontSize: '52px', fontWeight: 600, letterSpacing: '-0.03em', lineHeight: 0.9, color: urgent ? 'var(--pf-alert)' : 'var(--pf-head)' }}>{total}</span>
                  <span style={{ fontFamily: display, fontSize: '19px', fontWeight: 500, color: 'var(--pf-head)' }}>{total === 1 ? 'thing needs you' : 'things need you'}</span>
                </div>
                <div className="pf-scroll" style={{ flex: 1, minHeight: 0, overflowY: fit ? 'auto' : 'visible', margin: '0 -8px' }}>
                  {actions.map((a) => (
                    <a key={a.label} href={a.href} className="pf-row" style={{ display: 'flex', alignItems: 'center', gap: '14px', minHeight: '54px', padding: '8px 12px', borderRadius: '12px', textDecoration: 'none' }}>
                      <span style={{ minWidth: '34px', height: '34px', padding: '0 8px', borderRadius: '10px', display: 'grid', placeItems: 'center', flexShrink: 0, fontFamily: display, fontSize: '15px', fontWeight: 600, background: a.urgent ? 'var(--pf-alert)' : 'var(--pf-neutral-soft)', color: a.urgent ? '#fff' : 'var(--pf-head)' }}>{a.n}</span>
                      <span style={{ flex: 1, minWidth: 0 }}>
                        <span style={{ display: 'block', fontFamily: display, fontSize: '15px', fontWeight: 500, color: 'var(--pf-head)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{a.label}</span>
                        {a.sub && <span style={{ display: 'block', fontFamily: mono, fontSize: '11.5px', color: a.urgent ? 'var(--pf-alert)' : 'var(--pf-faint)', marginTop: '2px', lineHeight: 1.4 }}>{a.sub}</span>}
                      </span>
                      <ChevronRight size={16} strokeWidth={1.75} style={{ color: 'var(--pf-faint)', flexShrink: 0 }} />
                    </a>
                  ))}
                </div>
              </>
            ) : (
              <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '12px', padding: '28px 12px 36px' }}>
                <span style={{ width: '52px', height: '52px', borderRadius: '50%', display: 'grid', placeItems: 'center', background: 'var(--pf-green-soft)', color: 'var(--pf-success)' }}><Check size={24} strokeWidth={2} /></span>
                <span style={{ fontFamily: display, fontSize: '19px', fontWeight: 500, color: 'var(--pf-head)' }}>All clear</span>
              </div>
            )}
          </section>

          {/* 2 — the four numbers. */}
          <div style={{ display: 'grid', gap: '14px', gridTemplateColumns: fit ? 'repeat(4, minmax(0, 1fr))' : 'repeat(auto-fit, minmax(min(100%, 150px), 1fr))', ...(fit ? { gridColumn: '1 / -1', gridRow: 2 } : {}) }}>
            {stats.map((s) => <Stat key={s.label} s={s} />)}
          </div>

        {/* 3 — what just happened. Quiet. */}
        <section aria-label="Activity" className="pf-glass" style={{ ...card, ...(fit ? { gridColumn: 2, gridRow: 1 } : {}), minHeight: 0, display: 'flex', flexDirection: 'column', padding: '16px 8px 8px' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', padding: '0 10px 8px' }}>
            <h2 style={cardTitle}>Activity</h2>
            <button onClick={onRefresh} aria-label="Refresh activity" title="Refresh" style={{ width: '32px', height: '32px', margin: '-6px -4px', borderRadius: '10px', border: 'none', background: 'transparent', color: 'var(--pf-faint)', cursor: 'pointer', display: 'grid', placeItems: 'center' }}><RefreshCw size={14} strokeWidth={1.75} /></button>
          </div>
          <div className="pf-scroll" style={{ flex: 1, minHeight: 0, overflowY: fit ? 'auto' : 'visible' }}>
            {activity === null ? <div style={{ padding: '0 10px' }}><Skeleton height="220px" /></div>
              : activity.length === 0 ? <p style={{ fontFamily: display, fontSize: '13px', color: 'var(--pf-faint)', margin: '18px 10px' }}>Nothing yet</p>
              : activity.map((a, i) => (
                <div key={`${a.title}_${a.when.getTime()}_${i}`} className="pf-note" style={{ display: 'flex', alignItems: 'center', gap: '11px', padding: '8px 10px', animationDelay: `${Math.min(i * 35, 400)}ms` }}>
                  <div style={{ position: 'relative', flexShrink: 0 }}>
                    <span style={{ width: '32px', height: '32px', borderRadius: '50%', background: 'var(--pf-neutral-soft)', color: 'var(--pf-muted)', display: 'grid', placeItems: 'center', overflow: 'hidden' }}>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      {a.avatar ? <img loading="lazy" decoding="async" src={a.avatar} alt="" style={{ width: '32px', height: '32px', objectFit: 'cover', display: 'block' }} /> : a.icon}
                    </span>
                    {a.avatar && <span style={{ position: 'absolute', right: '-3px', bottom: '-3px', width: '15px', height: '15px', borderRadius: '50%', background: 'var(--pf-card-solid)', color: 'var(--pf-muted)', display: 'grid', placeItems: 'center', border: '2px solid var(--pf-card-solid)' }}>{a.icon}</span>}
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontFamily: display, fontSize: '13px', color: 'var(--pf-text)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      <span style={{ fontWeight: 500, color: 'var(--pf-head)' }}>{a.title}</span> <span style={{ color: 'var(--pf-muted)' }}>{a.detail}</span>
                    </div>
                    <div style={{ fontFamily: mono, fontSize: '10.5px', color: 'var(--pf-faint)', marginTop: '2px' }}>
                      {ago(a.when)}{a.amount ? ` · ${a.amount}` : ''}
                    </div>
                  </div>
                  {a.chip && <Chip tone={a.chip.tone}>{a.chip.label}</Chip>}
                </div>
              ))}
          </div>
          <Link href="/admin/emails" className="pf-row" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', margin: '6px 0 0', padding: '10px', borderRadius: '12px', borderTop: '1px solid var(--pf-border)', borderTopLeftRadius: 0, borderTopRightRadius: 0, textDecoration: 'none' }}>
            <span style={{ fontFamily: display, fontSize: '13px', color: 'var(--pf-muted)' }}>Notifications, 24h</span>
            <span style={{ display: 'flex', alignItems: 'center', gap: '8px', fontFamily: mono, fontSize: '11.5px', color: mail?.failed ? 'var(--pf-alert)' : 'var(--pf-faint)' }}>
              {mail ? `${mail.sent} sent${mail.failed ? ` · ${mail.failed} failed` : ''}` : '…'}
              <ChevronRight size={14} strokeWidth={1.75} />
            </span>
          </Link>
        </section>
      </div>
    </div>
  )
}
