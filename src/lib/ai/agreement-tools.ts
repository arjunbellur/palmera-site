// The standard agreement and amendments to signed ones, for Palmera's own AI
// connection (Jordan, Dec 29 #112 and #114). Server only, imported by
// ./admin-tools.ts; none of these is in BUSINESS_TOOLS.
//
// What a partner is asked to sign, and what is sent or signed, is saved in two
// calls: the first changes nothing and says what would happen, the second
// carries confirm: true.
import { ContractError, changesIn, editSections, hasChanges, languageGaps, type ContractPair } from '@/lib/contract-shape'
import { currentStandard, saveStandard } from '@/lib/partner-contract'
import { adminDb } from '@/lib/firebase-admin'
import { amendmentsOf, amendmentsWith, countersignAmendment, createAmendment, deleteAmendment, sendAmendment, sendToEveryone, signedPartners, updateAmendment, withdrawAmendment } from '@/lib/amendments'
import { AMENDMENT_STATUS, blocksFromText, textFromBlocks, type Amendment } from '@/lib/amendment-shape'
import type { AgreementBlock } from '@/lib/partner-agreement'
import { logAudit, type AiKeyCtx } from './keys'
import { ToolError, type ToolDef } from './tools'

type Json = Record<string, unknown>
const CONFIRM = { type: 'boolean', description: 'Leave out on the first call: nothing is saved and you get back what would happen. Send true only after the user has seen exactly that and said yes in the chat.' }
const ASK = 'Nothing was changed. Show the user exactly this and ask them to approve. When they say yes, call again with the same values and confirm: true.'
const asTool = async <T>(run: () => Promise<T>): Promise<T> => {
  try { return await run() } catch (e) { if (e instanceof ContractError) throw new ToolError(e.message); throw e }
}
const by = (key: AiKeyCtx) => `ai-connector:${key.name}`
const out = (b: AgreementBlock) => (b.kind === 'ul' ? b.items : b.kind === 'h' ? `## ${b.text}` : b.text)
const sections = (p: ContractPair) => p.en.sections.map((s, i) => ({ number: i + 1, en: { title: s.heading, paragraphs: s.blocks.map(out) }, fr: p.fr.sections[i] ? { title: p.fr.sections[i].heading, paragraphs: p.fr.sections[i].blocks.map(out) } : null }))
const TEXT = { type: 'object', additionalProperties: false, properties: { title: { type: 'string' }, paragraphs: { type: 'array', description: 'Each item is a paragraph, or a list of strings for bullet points. Start a paragraph with "## " for a sub-heading.', items: { anyOf: [{ type: 'string' }, { type: 'array', items: { type: 'string' } }] } } } }

const standardTools: ToolDef[] = [
  {
    name: 'get_standard_agreement', title: 'The standard agreement', scope: 'read',
    description: 'The agreement every new partner is asked to sign: its version, and every section with its number, title and paragraphs in English and French. Read this before edit_standard_agreement. For one partner\'s own text use get_partner_contract.',
    inputSchema: { type: 'object', additionalProperties: false, properties: {} }, annotations: { readOnlyHint: true },
    run: async () => { const s = await currentStandard(); return { version: s.versionId, sections: sections(s.text) } },
  },
  {
    name: 'edit_standard_agreement', title: 'Edit the standard agreement', scope: 'publish',
    description: 'Change the agreement that partners who have NOT signed yet are asked to sign. Agreements already signed keep the exact text they were signed with (use an amendment for those), and copies changed for one partner stay as they are. `version`: from get_standard_agreement. action "replace": new title and paragraphs for section `section`. "add": a new section after `section` (0 = first). "remove": delete it. "reset": back to the text that comes with the site. Always give both languages, saying the same thing. Never write legal wording yourself: use the words the user gives you. Call it without confirm first.',
    inputSchema: { type: 'object', additionalProperties: false, required: ['version', 'action'], properties: { version: { type: 'string' }, action: { type: 'string', enum: ['replace', 'add', 'remove', 'reset'] }, section: { type: 'integer', minimum: 0 }, en: TEXT, fr: TEXT, confirm: CONFIRM } },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false },
    run: (a, key) => asTool(async () => {
      const std = await currentStandard()
      if (String(a.version) !== std.versionId) throw new ToolError(`the standard agreement is now version ${std.versionId}: read it again with get_standard_agreement`)
      const next = a.action === 'reset' ? null : editSections(std.ids, a)
      if (a.confirm !== true) {
        const n = Number(a.section)
        const at = a.action === 'add' ? n : n - 1
        const g = next ? languageGaps(next) : null, uneven = !!g && (g.onlyEn.length > 0 || g.onlyFr.length > 0 || g.addedDiffers)
        return { saved: false, change: a.action, ...(next ? { section: n, before: a.action === 'add' ? null : sections(std.text)[at], after: a.action === 'remove' ? null : sections(next)[at], ...(uneven ? { warning: 'English and French no longer change the same sections.' } : {}) } : { after: 'the text that comes with the site' }), affects: 'partners who have not signed yet and have no copy of their own', next: ASK }
      }
      const r = await saveStandard(next, std.versionId, by(key))
      await logAudit(key, 'edit_standard_agreement', { action: a.action, section: a.section, from: std.versionId }, { ok: true, summary: `Standard agreement: ${a.action} ${a.section ?? ''} (${std.versionId} to ${r.versionId})`, targetId: r.versionId })
      return { saved: true, version: r.versionId, changedFromSiteText: next ? hasChanges(changesIn(next.en, 'en')) || hasChanges(changesIn(next.fr, 'fr')) : false }
    }),
  },
]

const line = (a: Amendment) => ({
  amendmentId: a.id, partner: a.partnerName, number: a.number, status: AMENDMENT_STATUS[a.status].en, title: a.title, why: a.reason, text: { en: textFromBlocks(a.body.en), fr: textFromBlocks(a.body.fr) },
  sent: a.sentAt, emailed: a.emailedAt, ...(a.emailError ? { emailProblem: a.emailError } : {}), signed: a.signature ? { by: a.signature.typedSignature, role: a.signature.signatoryRole, at: a.signature.signedAt } : null, countersigned: a.countersign?.executedAt ?? null,
})
const uidOf = async (a: Json): Promise<string> => {
  const v = String(a.providerId ?? a.companyId ?? '').trim()
  if (!/^[A-Za-z0-9_-]{4,128}$/.test(v)) throw new ToolError('give companyId or providerId')
  if (a.providerId) return v
  const uid = (await adminDb().collection('companies').doc(v).get()).data()?.providerId
  if (!uid) throw new ToolError('that business does not exist')
  return String(uid)
}
const BOTH = (description: string) => ({ type: 'object', additionalProperties: false, required: ['en', 'fr'], description, properties: { en: { type: 'string' }, fr: { type: 'string' } } })
const WORDS = {
  title: BOTH('What it is about, for example "Section 6A: payment collection".'),
  why: BOTH('One or two plain sentences for the partner: what changes and why. It goes in the email.'),
  text: BOTH('The words that will be signed. A blank line starts a paragraph, "- " a bullet point, "## " a sub-heading.'),
}
const textOf = (a: Json) => {
  const x = a.text as { en?: unknown; fr?: unknown } | undefined
  return { title: a.title, reason: a.why, body: { en: blocksFromText(String(x?.en ?? '')), fr: blocksFromText(String(x?.fr ?? '')) } }
}
const ONE = { amendmentId: { type: 'string', description: 'From list_amendments.' } }

const amendmentTools: ToolDef[] = [
  {
    name: 'list_amendments', title: 'Amendments to signed agreements', scope: 'read',
    description: 'Amendments to partners\' signed agreements, with their words and status: Draft, Sent, Signed by partner, Countersigned or Withdrawn. Give companyId or providerId for one partner, or status for all partners.',
    inputSchema: { type: 'object', additionalProperties: false, properties: { companyId: { type: 'string' }, providerId: { type: 'string' }, status: { type: 'string', enum: ['draft', 'sent', 'signed', 'countersigned', 'withdrawn'] } } },
    annotations: { readOnlyHint: true },
    run: async (a) => {
      const all = a.companyId || a.providerId ? await amendmentsOf(await uidOf(a)) : a.status ? await amendmentsWith(a.status as Amendment['status']) : null
      if (!all) throw new ToolError('give companyId, providerId or status')
      return { amendments: all.filter((x) => !a.status || x.status === a.status).map(line) }
    },
  },
  {
    name: 'save_amendment', title: 'Draft an amendment', scope: 'write',
    description: 'Create a draft amendment to a partner\'s SIGNED agreement (companyId or providerId), or change a draft (amendmentId). Nothing is sent: use send_amendment for that. Give title, why and text in English and French. Never write legal wording yourself: use the words the user gives you.',
    inputSchema: { type: 'object', additionalProperties: false, required: ['title', 'why', 'text'], properties: { companyId: { type: 'string' }, providerId: { type: 'string' }, ...ONE, ...WORDS } },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    run: (a, key) => asTool(async () => {
      const r = a.amendmentId ? await updateAmendment(a.amendmentId, textOf(a), by(key)) : await createAmendment(await uidOf(a), textOf(a), by(key))
      await logAudit(key, 'save_amendment', { amendmentId: r.id }, { ok: true, summary: `Draft amendment ${r.number} for ${r.partnerName}`, targetId: r.id })
      return { saved: true, amendment: line(r) }
    }),
  },
  {
    name: 'send_amendment', title: 'Send an amendment to sign', scope: 'publish',
    description: 'Send a draft amendment: the partner gets an email with what changes and why, and a link to read and sign it in their dashboard. Its text can no longer change after that. everyone: true sends the same amendment to every partner who has signed the agreement, each with their own copy to sign. Call it without confirm first.',
    inputSchema: { type: 'object', additionalProperties: false, required: ['amendmentId'], properties: { ...ONE, everyone: { type: 'boolean' }, confirm: CONFIRM } },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false },
    run: (a, key) => asTool(async () => {
      const x = await one(a.amendmentId), all = a.everyone === true
      if (a.confirm !== true) return { sent: false, to: all ? (await signedPartners()).map((p) => p.name) : [x.partnerName], amendment: line(x), next: ASK }
      const r = all ? await sendToEveryone(x.id, by(key)) : line(await sendAmendment(x.id, by(key)))
      await logAudit(key, 'send_amendment', { amendmentId: x.id, everyone: all }, { ok: true, summary: `Amendment "${x.title.en}" sent to ${all ? 'everyone who signed' : x.partnerName}`, targetId: x.id })
      return all ? { result: r } : { sent: true, amendment: r }
    }),
  },
  {
    name: 'close_amendment', title: 'Countersign, withdraw or delete an amendment', scope: 'publish',
    description: 'action "countersign": sign for Palmera an amendment the partner has signed, in the name of the representative set in the admin. "withdraw": take back one that is sent and not signed. "delete": remove a draft. Call it without confirm first.',
    inputSchema: { type: 'object', additionalProperties: false, required: ['amendmentId', 'action'], properties: { ...ONE, action: { type: 'string', enum: ['countersign', 'withdraw', 'delete'] }, confirm: CONFIRM } },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false },
    run: (a, key) => asTool(async () => {
      const run = a.action === 'countersign' ? countersignAmendment : a.action === 'withdraw' ? withdrawAmendment : a.action === 'delete' ? deleteAmendment : null
      if (!run) throw new ToolError('action must be countersign, withdraw or delete')
      const x = await one(a.amendmentId)
      if (a.confirm !== true) return { done: false, action: a.action, amendment: line(x), next: ASK }
      const r = await run(x.id, by(key))
      await logAudit(key, 'close_amendment', { amendmentId: x.id, action: a.action }, { ok: true, summary: `Amendment ${x.number} of ${x.partnerName}: ${a.action}`, targetId: x.id })
      return { done: true, action: a.action, amendment: line(r) }
    }),
  },
]
async function one(id: unknown): Promise<Amendment> {
  const s = String(id ?? ''), uid = s.slice(0, s.lastIndexOf('_'))
  const a = uid ? (await amendmentsOf(uid)).find((x) => x.id === s) : null
  if (!a) throw new ToolError('that amendment does not exist (ids come from list_amendments)')
  return a
}

export const AGREEMENT_TOOLS: ToolDef[] = [...standardTools, ...amendmentTools]
