// ─────────────────────────────────────────────────────────────────────────
// Palmera Provider Partnership Agreement — types, version, and accessors.
//
// The agreement TEXT lives in ./partner-agreement-content.ts, which is
// AUTO-GENERATED from the source .docx files. Never hand-edit the legal text:
// regenerate it, then bump AGREEMENT_VERSION below.
//
// The agreement body interpolates NO partner details — §Intro identifies the
// counterparty as "the business identified during the Palmera onboarding
// process". The only variable fields are in the signature block, which is
// rendered from data (see AgreementSignatures). This is deliberate: it makes it
// impossible to render a blank placeholder inside legal text a partner signs.
// ─────────────────────────────────────────────────────────────────────────
import { AGREEMENT_CONTENT } from './partner-agreement-content'
import { SECTION_6 } from './partner-agreement-section6'

/** Bump whenever the agreement text changes. Recorded on every acceptance. */
export const AGREEMENT_VERSION = 'v2.2-2026-12'
/** Section 6 before 6A was added. */
export const AGREEMENT_V21 = 'v2.1-2026-12'
/** The text of ./partner-agreement-content.ts, signed before 2026-12-23. */
export const AGREEMENT_V20 = 'v2.0-2026-09'

export type AgreementLocale = 'fr' | 'en'

export type AgreementBlock =
  | { kind: 'p'; text: string }
  | { kind: 'h'; text: string }
  | { kind: 'ul'; items: string[] }

export interface AgreementSection {
  heading: string
  blocks: AgreementBlock[]
}

export interface AgreementContent {
  title: string
  intro: AgreementBlock[]
  sections: AgreementSection[]
}

/**
 * Palmera's fixed legal entity, as named on the agreement. This is a static
 * legal fact, so it stays in code. The human countersignatory (representative
 * name + title) is NOT here — it is configured through the admin UI and stored
 * in Firestore (`config/countersignatory`), so nobody edits source to sign.
 */
export const PALMERA_SIGNATORY = {
  entity: 'Palmera Services LLC',
} as const

export interface AgreementParty {
  name: string
  title: string
  date: string
}

export interface AgreementSignatures {
  effectiveDate: string
  palmera: AgreementParty & { entity: string }
  provider: AgreementParty & { businessName: string }
  /** When true, the provider has signed but Palmera has not yet countersigned. */
  palmeraPending?: boolean
}

/** Signature-block labels, transcribed verbatim from each source document. */
export const SIGNATURE_LABELS: Record<AgreementLocale, Record<string, string>> = {
  en: {
    effectiveDate: 'Effective Date',
    palmeraHeading: 'Palmera Services LLC',
    providerHeading: 'Provider Partner',
    businessName: 'Business Name',
    representative: 'Authorized Representative',
    title: 'Title',
    date: 'Date',
    awaitingCountersignature: 'Awaiting Palmera countersignature',
  },
  fr: {
    effectiveDate: 'Date d’entrée en vigueur',
    palmeraHeading: 'PALMERA SERVICES LLC',
    providerHeading: 'LE PARTENAIRE',
    businessName: 'Nom de l’établissement',
    representative: 'Représentant autorisé',
    title: 'Fonction',
    date: 'Date',
    awaitingCountersignature: 'En attente de la contresignature de Palmera',
  },
}

// ── v2.1 (Jordan, Dec 22 #80) ───────────────────────────────────────────────
// Two changes to v2.0, word for word as Palmera already put them on partners'
// own copies: section 6 pays out within 7 business days of the end of free
// cancellation (was every two weeks), and a new section 12A lets either side
// leave with 30 days' notice. v2.0 stays whole: it is what earlier partners
// signed, and they must keep seeing it.
/** Where 12A sits among the standard sections. */
export const SECTION_12A = 12
const V21 = {
  en: {
    old: 'Provider payouts are generally processed on a biweekly basis, subject to:',
    payout: 'Customer payments are held by Palmera until the free-cancellation period of the booking ends. Palmera then sends the Provider its payout within seven (7) business days, subject to:',
    notice: 'Palmera will notify the Provider in advance of any change to this payout timeline.',
    exit: { heading: '12A. TERMINATION BY EITHER PARTY', blocks: [
      { kind: 'p', text: "Either party may terminate this Agreement at any time, for any reason, by giving the other party thirty (30) days' written notice." },
      { kind: 'p', text: 'Reservations confirmed before the end of the notice period will be honored, and any amounts owed for completed transactions will be settled.' }] },
  },
  fr: {
    old: 'Les versements au Partenaire sont généralement effectués toutes les deux (2) semaines, sous réserve notamment :',
    payout: 'Les paiements des clients sont conservés par Palmera jusqu’à la fin de la période d’annulation gratuite de la réservation. Palmera verse ensuite au Partenaire les sommes qui lui sont dues dans un délai de sept (7) jours ouvrés, sous réserve notamment :',
    notice: 'Palmera informera le Partenaire à l’avance de toute modification de ce délai de versement.',
    exit: { heading: "12A. RÉSILIATION PAR L'UNE OU L'AUTRE DES PARTIES", blocks: [
      { kind: 'p', text: "Chacune des parties peut résilier le présent Contrat à tout moment, pour quelque raison que ce soit, moyennant un préavis écrit de trente (30) jours adressé à l'autre partie." },
      { kind: 'p', text: 'Les réservations confirmées avant la fin du préavis seront honorées, et les montants dus au titre des transactions effectuées seront réglés.' }] },
  },
} satisfies Record<AgreementLocale, { old: string; payout: string; notice: string; exit: AgreementSection }>

function amended(locale: AgreementLocale): AgreementContent {
  const base = AGREEMENT_CONTENT[locale], c = V21[locale]
  const sections = base.sections.map((s) => {
    const at = s.blocks.findIndex((b) => b.kind === 'p' && b.text === c.old)
    if (at < 0) return s
    // The payout paragraph, and the last line of the same section.
    return { ...s, blocks: s.blocks.map((b, i): AgreementBlock => (i === at ? { kind: 'p', text: c.payout } : i === s.blocks.length - 1 ? { kind: 'p', text: c.notice } : b)) }
  })
  return { ...base, sections: [...sections.slice(0, SECTION_12A), c.exit as AgreementSection, ...sections.slice(SECTION_12A)] }
}
const TEXT_V21: Record<AgreementLocale, AgreementContent> = { en: amended('en'), fr: amended('fr') }

// ── v2.2 (Jordan, Dec 29 #114) ──────────────────────────────────────────────
// The new section 6, with 6A. Everything else is v2.1.
const SECTION_6_AT = 5
const withSection6 = (l: AgreementLocale): AgreementContent => ({ ...TEXT_V21[l], sections: TEXT_V21[l].sections.map((s, i) => (i === SECTION_6_AT ? SECTION_6[l] : s)) })
const CURRENT: Record<AgreementLocale, AgreementContent> = { en: withSection6('en'), fr: withSection6('fr') }
/** Every text that came with the site. One saved by an admin since is kept in
 *  the database (./partner-contract.ts) and starts with `std-`. */
const TEXTS: Record<string, Record<AgreementLocale, AgreementContent>> = { [AGREEMENT_VERSION]: CURRENT, [AGREEMENT_V21]: TEXT_V21, [AGREEMENT_V20]: AGREEMENT_CONTENT }

/** The agreement text for a locale. French is the fallback. Give the version
 *  a partner signed to get THAT text; without one, today's. */
export function getAgreement(locale: AgreementLocale, signedVersion?: string | null): AgreementContent {
  // Anything older or unknown is what partners signed before versions changed.
  const of = signedVersion ? TEXTS[signedVersion] ?? AGREEMENT_CONTENT : CURRENT
  return of[locale] ?? of.fr
}

export function formatAgreementDate(iso: string, locale: AgreementLocale): string {
  return new Date(iso).toLocaleDateString(locale === 'fr' ? 'fr-FR' : 'en-GB', {
    day: 'numeric', month: 'long', year: 'numeric',
  })
}
