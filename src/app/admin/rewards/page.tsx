'use client'
// Rewards partners: where members can redeem their rewards, in the order the
// app shows them. Every change saves the whole list.
import { useEffect, useState } from 'react'
import { adminApi } from '@/lib/admin-client'
import { getAllCompanies } from '@/lib/firestore'
import type { RewardsPartner, PartnerReward } from '@/lib/rewards-partners'
import { ScreenHeader, Chip, GhostButton, EmptyState, Skeleton, fieldStyle } from '@/components/partner/ui'
import { ChevronUp, ChevronDown, Gift } from 'lucide-react'

const f: React.CSSProperties = { ...fieldStyle, minHeight: '36px', padding: '7px 10px', fontSize: '12.5px', width: 'auto' }
const faint: React.CSSProperties = { fontFamily: 'var(--font-sans)', fontSize: '12px', color: 'var(--pf-faint)' }
const arrow: React.CSSProperties = { width: '32px', height: '32px', borderRadius: '9px', border: '1px solid var(--pf-border)', background: 'transparent', color: 'var(--pf-gold)', cursor: 'pointer', display: 'grid', placeItems: 'center', padding: 0 }
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Dakar' })
const state = (p: RewardsPartner): { label: string; tone: 'green' | 'gold' | 'neutral' } => {
  const t = today()
  if (p.from && t < p.from) return { label: `Starts ${p.from}`, tone: 'gold' }
  if (p.until && t > p.until) return { label: 'Ended', tone: 'neutral' }
  return { label: 'Live', tone: 'green' }
}

export default function AdminRewards() {
  const [list, setList] = useState<RewardsPartner[] | null>(null)
  const [companies, setCompanies] = useState<{ id: string; name: string }[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [draft, setDraft] = useState<Record<string, { title: string; limit: string }>>({})

  useEffect(() => {
    adminApi<{ partners: RewardsPartner[] }>('GET', '/api/admin/rewards').then((r) => setList(r.partners)).catch((e) => { setList([]); setError((e as Error).message) })
    getAllCompanies().then((cs) => setCompanies(cs.map((c) => ({ id: c.id!, name: c.name || 'Untitled' })).sort((a, b) => a.name.localeCompare(b.name)))).catch(() => {})
  }, [])
  const save = async (next: RewardsPartner[]) => {
    const before = list
    setList(next); setBusy(true); setError('')
    try { const r = await adminApi<{ partners: RewardsPartner[] }>('POST', '/api/admin/rewards', { partners: next }); setList(r.partners) }
    catch (e) { setList(before); setError((e as Error).message) }
    setBusy(false)
  }
  if (!list) return <div className="pf-in"><ScreenHeader title="Rewards partners" /><Skeleton height={120} /></div>
  const patch = (i: number, p: Partial<RewardsPartner>) => save(list.map((x, n) => (n === i ? { ...x, ...p } : x)))
  const move = (i: number, d: -1 | 1) => { const n = list.slice(); const j = i + d; if (j < 0 || j >= n.length) return; [n[i], n[j]] = [n[j], n[i]]; void save(n) }
  const canAdd = companies.filter((c) => !list.some((p) => p.companyId === c.id))
  const addReward = (i: number) => {
    const d = draft[list[i].companyId]
    if (!d?.title.trim()) return
    const n = parseInt(d.limit, 10)
    const r: PartnerReward = { title: d.title.trim(), rewardId: null, limitPerMember: n > 0 ? n : null }
    setDraft((x) => ({ ...x, [list[i].companyId]: { title: '', limit: '' } }))
    void patch(i, { rewards: [...list[i].rewards, r] })
  }

  return (
    <div className="pf-in">
      <ScreenHeader title="Rewards partners" />
      {error && <p role="alert" style={{ ...faint, color: 'var(--pf-alert)', margin: '0 0 12px' }}>{error}</p>}
      {list.length === 0 && <EmptyState icon={<Gift size={22} strokeWidth={1.5} />} title="No rewards partners yet" body="Add the businesses where members can redeem their rewards." />}
      <div style={{ display: 'grid', gap: '12px', maxWidth: '860px', opacity: busy ? 0.6 : 1 }}>
        {list.map((p, i) => {
          const st = state(p)
          const d = draft[p.companyId] ?? { title: '', limit: '' }
          return (
            <section key={p.companyId} className="pf-glass" style={{ borderRadius: '16px', padding: '16px 18px' }}>
              <div style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap' }}>
                <span style={{ fontFamily: 'var(--font-display)', fontSize: '15px', color: 'var(--pf-gold)', flex: '0 0 1.4rem' }}>{i + 1}</span>
                <span style={{ flex: '1 1 10rem', fontFamily: 'var(--font-serif)', fontSize: '15px', color: 'var(--pf-text)' }}>{p.name || 'Business'}</span>
                <Chip tone={st.tone}>{st.label}</Chip>
                {(['from', 'until'] as const).map((k) => (
                  <label key={k} style={{ ...faint, display: 'flex', alignItems: 'center', gap: '6px' }}>{k === 'from' ? 'From' : 'Until'}
                    <input type="date" value={p[k] || ''} disabled={busy} onChange={(e) => patch(i, { [k]: e.target.value || null })} style={{ ...f, colorScheme: 'dark' }} />
                  </label>
                ))}
                <span style={{ display: 'flex', gap: '6px' }}>
                  <button type="button" aria-label={`Move ${p.name} up`} disabled={busy || i === 0} onClick={() => move(i, -1)} style={{ ...arrow, opacity: i === 0 ? 0.35 : 1 }}><ChevronUp size={15} strokeWidth={1.75} /></button>
                  <button type="button" aria-label={`Move ${p.name} down`} disabled={busy || i === list.length - 1} onClick={() => move(i, 1)} style={{ ...arrow, opacity: i === list.length - 1 ? 0.35 : 1 }}><ChevronDown size={15} strokeWidth={1.75} /></button>
                </span>
                <GhostButton tone="alert" disabled={busy} onClick={() => save(list.filter((_, n) => n !== i))}>Remove</GhostButton>
              </div>
              <div style={{ marginTop: '12px', paddingTop: '10px', borderTop: '1px solid var(--pf-border)' }}>
                {p.rewards.length === 0 && <p style={{ ...faint, margin: '0 0 8px' }}>Nothing set to redeem here yet.</p>}
                {p.rewards.map((r, n) => (
                  <div key={n} style={{ display: 'flex', gap: '10px', alignItems: 'center', padding: '5px 0' }}>
                    <span style={{ flex: 1, fontFamily: 'var(--font-sans)', fontSize: '13.5px', color: 'var(--pf-text)' }}>{r.title}</span>
                    <span style={faint}>{r.limitPerMember ? `${r.limitPerMember} per member` : 'No limit'}</span>
                    <GhostButton disabled={busy} onClick={() => patch(i, { rewards: p.rewards.filter((_, m) => m !== n) })}>Remove</GhostButton>
                  </div>
                ))}
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '8px' }}>
                  <input aria-label={`Reward at ${p.name}`} placeholder="What can be redeemed" maxLength={80} value={d.title} onChange={(e) => setDraft((x) => ({ ...x, [p.companyId]: { ...d, title: e.target.value } }))} onKeyDown={(e) => e.key === 'Enter' && addReward(i)} style={{ ...f, flex: '2 1 14rem' }} />
                  <input aria-label="Limit per member" placeholder="Limit per member" inputMode="numeric" value={d.limit} onChange={(e) => setDraft((x) => ({ ...x, [p.companyId]: { ...d, limit: e.target.value.replace(/\D/g, '') } }))} style={{ ...f, flex: '0 1 9.5rem' }} />
                  <GhostButton tone="gold" disabled={busy || !d.title.trim()} onClick={() => addReward(i)}>Add</GhostButton>
                </div>
              </div>
            </section>
          )
        })}
      </div>
      <select aria-label="Add a rewards partner" value="" disabled={busy || !canAdd.length} onChange={(e) => { const c = companies.find((x) => x.id === e.target.value); if (c) void save([...list, { companyId: c.id, name: c.name, from: null, until: null, rewards: [] }]) }} style={{ ...f, marginTop: '14px', minWidth: '16rem' }}>
        <option value="">+ Add a business</option>
        {canAdd.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
      </select>
    </div>
  )
}
