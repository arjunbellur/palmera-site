'use client'
// Admin: write to every member, or to one city.
import { useEffect, useState } from 'react'
import { ScreenHeader } from '@/components/partner/ui'
import { getMarkets } from '@/lib/config'
import { getAllExperiencesAdmin } from '@/lib/firestore'
import PushPanel from '@/components/admin/PushPanel'
import { inApp } from '@/lib/listing-window'
import DailyPicks from '@/components/admin/DailyPicks'

export default function AdminPush() {
  const [cities, setCities] = useState<{ id: string; name: string }[]>([])
  const [events, setEvents] = useState<{ id: string; title: string }[]>([])
  useEffect(() => { getAllExperiencesAdmin().then((all) => setEvents(all.filter((e) => e.status === 'published' && !e.demo && inApp(e)).map((e) => ({ id: e.id!, title: `${e.title} · ${e.provider || ''}` })).sort((a, b) => a.title.localeCompare(b.title)))).catch(() => {}) }, [])
  useEffect(() => { getMarkets().then((m) => setCities((m?.cities ?? []).filter((c) => c.enabled).map((c) => ({ id: String(c.id).toLowerCase(), name: c.name })))).catch(() => {}) }, [])
  return (
    <div className="pf-in">
      <ScreenHeader title="Push messages" />
      <PushPanel api="/api/admin/push" cities={cities} events={events} canSwitch templates />
      <DailyPicks listings={events} />
    </div>
  )
}
