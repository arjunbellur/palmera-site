'use client'
// Catalogue — everything about what members can see: the Featured tonight
// picks and every live listing with the category the app files it under.
// (Consolidation step 3: Featured left App growth, Categories became this.)
import { getAllExperiencesAdmin } from '@/lib/firestore'
import { useSWRLite } from '@/lib/swr-lite'
import FeaturedPanel from '@/components/admin/FeaturedPanel'
import NewOnPalmeraPanel from '@/components/admin/NewOnPalmeraPanel'
import HandpickedPanel from '@/components/admin/HandpickedPanel'
import OrderPanel from '@/components/admin/OrderPanel'
import AppSettingsPanel from '@/components/admin/AppSettingsPanel'
import AdminCategories from '../categories/page'

export default function AdminCatalogue() {
  const { data: experiences } = useSWRLite('admin:catalogue-experiences', () => getAllExperiencesAdmin())
  return (
    <>
      {experiences && <FeaturedPanel experiences={experiences} />}
      <NewOnPalmeraPanel />
      {experiences && <HandpickedPanel experiences={experiences} />}
      {experiences && <OrderPanel experiences={experiences} />}
      <AppSettingsPanel />
      <AdminCategories />
    </>
  )
}
