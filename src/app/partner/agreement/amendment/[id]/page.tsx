'use client'
import { useParams } from 'next/navigation'
import AmendmentView from '@/components/partner/AmendmentView'
import { usePartner } from '../../../PartnerContext'

export default function PartnerAmendment() {
  const { locale } = usePartner()
  return <AmendmentView id={decodeURIComponent(String(useParams<{ id: string }>()?.id || ''))} locale={locale} backTo="/partner/agreement" />
}
