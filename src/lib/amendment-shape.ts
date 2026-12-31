// An amendment to a signed Partnership Agreement (Jordan, Dec 29 #112): its
// shape and its checks. Pure, shared by the admin, the partner page and the
// server (./amendments.ts).
import type { AgreementBlock, AgreementContent, AgreementLocale, AgreementSignatures } from './partner-agreement'
import { PALMERA_SIGNATORY, formatAgreementDate } from './partner-agreement'
import { CONTRACT_LOCALES, ContractError, cleanBlocks } from './contract-shape'

export type AmendmentStatus = 'draft' | 'sent' | 'signed' | 'countersigned' | 'withdrawn'
export const AMENDMENT_STATUS: Record<AmendmentStatus, { en: string; fr: string; tone: 'neutral' | 'gold' | 'green' | 'alert' }> = {
  draft: { en: 'Draft', fr: 'Brouillon', tone: 'neutral' },
  sent: { en: 'Sent', fr: 'À signer', tone: 'gold' },
  signed: { en: 'Signed by partner', fr: 'Signé par vous', tone: 'gold' },
  countersigned: { en: 'Countersigned', fr: 'Contresigné', tone: 'green' },
  withdrawn: { en: 'Withdrawn', fr: 'Retiré', tone: 'neutral' },
}
type Both<T> = Record<AgreementLocale, T>
export interface AmendmentText {
  /** What it is about, for example "Section 6A". */
  title: Both<string>
  /** Why, in a sentence or two: for the email and above the text. Not part of what is signed. */
  reason: Both<string>
  /** What changes: the words that are signed. */
  body: Both<AgreementBlock[]>
}
export interface Amendment extends AmendmentText {
  id: string
  providerId: string
  partnerName: string
  number: number
  status: AmendmentStatus
  /** The agreement it amends. '' when the sign-off recorded no version. */
  agreementVersion: string
  agreementSignedAt: string
  /** Fingerprint of the words, fixed when it is sent. */
  versionId: string | null
  createdAt: string | null
  sentAt: string | null
  /** When the email left, or why it did not. */
  emailedAt: string | null
  emailError: string | null
  signature: { typedSignature: string; signatoryRole: string; businessName: string; signedAt: string; locale: AgreementLocale } | null
  countersign: { signatoryName: string; signatoryTitle: string; signatoryEntity: string; executedAt: string } | null
}

const line = (v: unknown, max: number, what: string): string => {
  const s = String(v ?? '').replace(/\s+/g, ' ').trim()
  if (!s) throw new ContractError(`${what} is missing`)
  if (s.length > max) throw new ContractError(`${what} is too long (at most ${max} characters)`)
  return s
}
const NAME: Both<string> = { en: 'English', fr: 'French' }
export function cleanAmendment(v: unknown): AmendmentText {
  const a = (v ?? {}) as Partial<Record<keyof AmendmentText, Partial<Both<unknown>>>>
  const each = <T>(f: (l: AgreementLocale) => T): Both<T> => ({ en: f('en'), fr: f('fr') })
  const body = each((l) => cleanBlocks(a.body?.[l], `${NAME[l]} text`))
  for (const l of CONTRACT_LOCALES) if (!body[l].length) throw new ContractError(`${NAME[l]} text is missing`)
  if (JSON.stringify(body).length > 200_000) throw new ContractError('The amendment is too long.')
  return { title: each((l) => line(a.title?.[l], 160, `${NAME[l]} title`)), reason: each((l) => line(a.reason?.[l], 1200, `${NAME[l]} explanation`)), body }
}

/** Text typed in a box: a blank line starts a paragraph, "- " a list line, "## " a sub-heading. */
export function blocksFromText(text: string): AgreementBlock[] {
  const out: AgreementBlock[] = []
  for (const part of text.replace(/\r\n?/g, '\n').split(/\n\s*\n/)) {
    let words: string[] = [], items: string[] = []
    const flush = () => {
      if (words.length) out.push({ kind: 'p', text: words.join(' ') })
      if (items.length) out.push({ kind: 'ul', items })
      words = []; items = []
    }
    for (const raw of part.split('\n')) {
      const l = raw.trim()
      if (!l) continue
      if (l.startsWith('## ')) { flush(); out.push({ kind: 'h', text: l.slice(3).trim() }) }
      else if (/^[-•] /.test(l)) { if (words.length) flush(); items.push(l.slice(2).trim()) }
      else { if (items.length) flush(); words.push(l) }
    }
    flush()
  }
  return out
}
export const textFromBlocks = (blocks: AgreementBlock[]): string =>
  blocks.map((b) => (b.kind === 'ul' ? b.items.map((i) => `- ${i}`).join('\n') : b.kind === 'h' ? `## ${b.text}` : b.text)).join('\n\n')

/** The amendment as a document, in the agreement's own layout. */
export function amendmentContent(a: Amendment, l: AgreementLocale): AgreementContent {
  const on = a.agreementSignedAt ? formatAgreementDate(a.agreementSignedAt, l) : ''
  return l === 'fr'
    ? { title: `AVENANT N° ${a.number}`, intro: [{ kind: 'p', text: `Convention de Partenariat Palmera${a.agreementVersion ? `, version ${a.agreementVersion}` : ''}, signée le ${on}.` }], sections: [{ heading: a.title.fr, blocks: a.body.fr }] }
    : { title: `AMENDMENT NO. ${a.number}`, intro: [{ kind: 'p', text: `Palmera Provider Partnership Agreement${a.agreementVersion ? `, version ${a.agreementVersion}` : ''}, signed on ${on}.` }], sections: [{ heading: a.title.en, blocks: a.body.en }] }
}
export function amendmentSignatures(a: Amendment, l: AgreementLocale): AgreementSignatures | undefined {
  if (!a.signature) return undefined
  const day = formatAgreementDate(a.signature.signedAt, l), c = a.countersign
  return {
    effectiveDate: day, palmeraPending: !c,
    palmera: { entity: c?.signatoryEntity || PALMERA_SIGNATORY.entity, name: c?.signatoryName || '', title: c?.signatoryTitle || '', date: c ? formatAgreementDate(c.executedAt, l) : '' },
    provider: { businessName: a.signature.businessName, name: a.signature.typedSignature, title: a.signature.signatoryRole, date: day },
  }
}
