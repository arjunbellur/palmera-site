// The "by interest" audience as the connector's tools take it.
import { INTEREST_CATEGORIES, INTEREST_SOURCES } from '@/lib/push-interest-shape'

export const INTEREST_SCHEMA = {
  type: 'object', additionalProperties: false, required: ['categories', 'sources'],
  properties: {
    categories: { type: 'array', minItems: 1, items: { type: 'string', enum: INTEREST_CATEGORIES.map((c) => c.id) } },
    sources: { type: 'array', minItems: 1, items: { type: 'string', enum: INTEREST_SOURCES.map((s) => s.id) }, description: 'picked = chosen at sign-up; booked = has booked such a listing; favourited = has saved one.' },
    city: { type: ['string', 'null'], description: 'A market id such as "dakar". Left out = any city.' },
  },
}
