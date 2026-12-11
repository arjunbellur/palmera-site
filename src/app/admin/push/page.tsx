'use client'
// Admin: write to every member, or to one city.
import { useEffect, useState } from 'react'
import { ScreenHeader } from '@/components/partner/ui'
import { getMarkets } from '@/lib/config'
import PushPanel from '@/components/admin/PushPanel'

export default function AdminPush() {
  const [cities, setCities] = useState<{ id: string; name: string }[]>([])
  useEffect(() => { getMarkets().then((m) => setCities((m?.cities ?? []).filter((c) => c.enabled).map((c) => ({ id: String(c.id).toLowerCase(), name: c.name })))).catch(() => {}) }, [])
  return (
    <div className="pf-in">
      <ScreenHeader title="Push messages" />
      <PushPanel api="/api/admin/push" cities={cities} />
    </div>
  )
}
