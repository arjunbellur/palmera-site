// Bills: a business bills a group for a stay or an event (a facture), and
// the group pays it between them in the app. This file is the dashboard's
// side: write the bill, its lines and the people paying, send it, follow it.
// Paying, claiming a line and refunds belong to the app and its server; the
// dashboard never writes `paidTotal`, `claims` or `payments`.
//
// bills/{id}: no client rule, so everything goes through the Admin SDK.
import { randomBytes } from 'crypto'
import { FieldValue } from 'firebase-admin/firestore'
import { adminDb } from '@/lib/firebase-admin'
import { MAX_UPLOAD_BYTES } from '@/lib/media-import'
import { storeImage } from '@/lib/partner-intake'
import { billSlots, linkState, relinkBill, releaseBill, slotState } from '@/lib/web-pay-server'

export class BillError extends Error {
  constructor(message: string, public status = 400) { super(message) }
}
type LinkState = 'waiting' | 'paid' | 'expired' | 'cancelled'
export type BillStatus = 'draft' | 'sent' | 'part_paid' | 'paid' | 'cancelled'
export interface BillPayer { id: string; name: string; phone: string }
export interface BillLine { id: string; description: string; unitPrice: number; qty: number; /** Set = this person owes the line. Empty = anyone on the bill can take it. */ payerId: string | null }
export interface BillInstalment { percent: number; dueDate: string | null }
export interface BillTransfer { payId: string; amountXof: number; reference: string; status: string }
export interface BankDetails { accountName: string; bankName: string; iban: string; rib: string; swift: string; note: string }
export interface BillInput { guests?: unknown; instalments?: unknown; title?: unknown; startDate?: unknown; endDate?: unknown; dueDate?: unknown; experienceId?: unknown; note?: unknown; payers?: unknown; lines?: unknown }
export interface BillView {
  id: string; companyId: string; companyName: string; number: string; title: string; status: BillStatus
  startDate: string | null; endDate: string | null; dueDate: string | null; experienceId: string | null; note: string
  /** The business's own facture, as a PDF, when one was attached. */
  pdfUrl: string | null
  currency: 'XOF'; guests: number; payers: BillPayer[]; lines: BillLine[]
  /** Set by the business: 2 to 4 payments adding up to 100%. Null = pay in full. */
  instalments: BillInstalment[] | null
  /** Bank transfers the app's server is holding or has confirmed. */
  transfers: BillTransfer[]
  total: number; paidTotal: number
  /** What each person owes from the lines given to them, and what is still open to anyone. */
  owed: { payerId: string; name: string; amount: number }[]; unassigned: number
  createdAt: string | null; sentAt: string | null
  /** The pay link, when one was made (src/lib/web-pay-server.ts). */
  web: { state: LinkState; /** One per person when several people pay, else one for the whole bill (payerId null). */ links: BillWebLink[] } | null
}
export interface BillWebLink { payerId: string | null; name: string; phone: string; amount: number; url: string; state: LinkState; guest: { name: string; phone: string } | null }
export const BILL_MAX_LINES = 60
export const BILL_MAX_PAYERS = 40

const COL = 'bills'
const DAY = /^\d{4}-\d{2}-\d{2}$/
const text = (v: unknown, max: number) => String(v ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max)
const day = (v: unknown, what: string, problems: string[]) => { const t = text(v, 10); if (!t) return null; if (!DAY.test(t) || Number.isNaN(Date.parse(t))) { problems.push(`${what} must be a date, YYYY-MM-DD`); return null } return t }
const key = () => randomBytes(5).toString('hex')
const iso = (v: unknown) => { const t = v as { toDate?: () => Date } | null; return t && typeof t.toDate === 'function' ? t.toDate().toISOString() : null }
const phoneOf = (v: unknown) => { const t = text(v, 24).replace(/[^\d+]/g, ''); return /^\+?\d{7,15}$/.test(t) ? (t.startsWith('+') ? t : `+${t}`) : '' }

/** Whatever was typed, checked and tidied. Throws one message listing every problem. */
export function cleanBill(input: BillInput) {
  const problems: string[] = []
  const title = text(input.title, 120)
  if (!title) problems.push('the bill needs a title')
  const startDate = day(input.startDate, 'startDate', problems), endDate = day(input.endDate, 'endDate', problems), dueDate = day(input.dueDate, 'dueDate', problems)
  if (startDate && endDate && endDate < startDate) problems.push('endDate is before startDate')
  const rawPayers = Array.isArray(input.payers) ? input.payers : []
  if (rawPayers.length > BILL_MAX_PAYERS) problems.push(`at most ${BILL_MAX_PAYERS} people on one bill`)
  const seen = new Set<string>()
  const payers: BillPayer[] = rawPayers.slice(0, BILL_MAX_PAYERS).map((p, i) => {
    const name = text(p?.name, 80), phone = phoneOf(p?.phone)
    if (!name) problems.push(`person ${i + 1} needs a name`)
    if (text(p?.phone, 24) && !phone) problems.push(`${name || `person ${i + 1}`}: the phone number needs its country code, for example +221 77 000 00 00`)
    let id = text(p?.id, 20).replace(/[^A-Za-z0-9_-]/g, '')
    if (!id || seen.has(id)) id = key()
    seen.add(id)
    return { id, name, phone }
  })
  const rawLines = Array.isArray(input.lines) ? input.lines : []
  if (rawLines.length > BILL_MAX_LINES) problems.push(`at most ${BILL_MAX_LINES} lines on one bill`)
  const lineIds = new Set<string>()
  const lines: BillLine[] = rawLines.slice(0, BILL_MAX_LINES).map((l, i) => {
    const description = text(l?.description, 160)
    const unitPrice = Math.round(Number(l?.unitPrice)), qty = l?.qty == null || l?.qty === '' ? 1 : Math.round(Number(l.qty))
    if (!description) problems.push(`line ${i + 1} needs a description`)
    if (!Number.isFinite(unitPrice) || unitPrice < 0 || unitPrice > 100_000_000) problems.push(`line ${i + 1}: the price is a whole number of XOF`)
    if (!Number.isFinite(qty) || qty < 1 || qty > 999) problems.push(`line ${i + 1}: the quantity is a whole number from 1 to 999`)
    // A line can name its payer by id, or by the person's name as typed.
    const want = text(l?.payerId ?? l?.payer, 80)
    const who = want ? payers.find((p) => p.id === want) ?? payers.find((p) => p.name.toLowerCase() === want.toLowerCase()) : null
    if (want && !who) problems.push(`line ${i + 1}: "${want}" is not one of the people on the bill`)
    let id = text(l?.id, 20).replace(/[^A-Za-z0-9_-]/g, '')
    if (!id || lineIds.has(id)) id = key()
    lineIds.add(id)
    return { id, description, unitPrice: Number.isFinite(unitPrice) ? unitPrice : 0, qty: Number.isFinite(qty) ? qty : 1, payerId: who ? who.id : null }
  })
  // Payment split (Dec 17 Night #33): the business sets it, 2 to 4 payments, 100% in all.
  const rawInst = Array.isArray(input.instalments) ? input.instalments : []
  const instalments = rawInst.map((r: Record<string, unknown>, i: number) => ({ percent: Math.round(Number(r?.percent)), dueDate: day(r?.dueDate, `instalment ${i + 1} date`, problems) }))
  if (instalments.length === 1 || instalments.length > 4) problems.push('a bill is paid in full or in 2, 3 or 4 payments')
  if (instalments.length && (instalments.some((r) => !(r.percent >= 1 && r.percent <= 99)) || instalments.reduce((s, r) => s + r.percent, 0) !== 100)) problems.push('the payments must add up to 100%')
  if (problems.length) throw new BillError(problems.join('; '))
  const guests = Math.min(500, Math.max(1, Math.round(Number(input.guests)) || 1))
  return { guests, instalments: instalments.length ? instalments : null, title, startDate, endDate, dueDate, experienceId: text(input.experienceId, 40).replace(/[^A-Za-z0-9_-]/g, '') || null, note: text(input.note, 500), payers, lines }
}

export const billTotal = (lines: BillLine[]) => lines.reduce((s, l) => s + l.unitPrice * l.qty, 0)

function view(id: string, d: FirebaseFirestore.DocumentData): BillView {
  const payers: BillPayer[] = Array.isArray(d.payers) ? d.payers : []
  const lines: BillLine[] = Array.isArray(d.lines) ? d.lines : []
  return {
    id, companyId: String(d.companyId || ''), companyName: String(d.companyName || ''), number: String(d.number || ''), title: String(d.title || ''), // Some have paid their own link, others not yet (see web-pay-server.ts).
    status: (d.status === 'draft' && Number(d.paidTotal) > 0 ? 'part_paid' : d.status || 'draft') as BillStatus,
    startDate: d.startDate ?? null, endDate: d.endDate ?? null, dueDate: d.dueDate ?? null, experienceId: d.experienceId ?? null, note: String(d.note || ''),
    pdfUrl: typeof d.pdfUrl === 'string' && d.pdfUrl ? d.pdfUrl : null,
    currency: 'XOF', guests: Number(d.guests) || 1, payers, lines, total: billTotal(lines), paidTotal: Number(d.paidTotal) || 0,
    instalments: Array.isArray(d.instalments) && d.instalments.length ? d.instalments.map((r: { percent?: unknown; dueDate?: unknown }) => ({ percent: Number(r?.percent) || 0, dueDate: typeof r?.dueDate === 'string' ? r.dueDate : null })) : null,
    transfers: d.transfers && typeof d.transfers === 'object' ? Object.entries(d.transfers as Record<string, { amountXof?: unknown; reference?: unknown; status?: unknown }>).map(([payId, t]) => ({ payId, amountXof: Number(t?.amountXof) || 0, reference: String(t?.reference || ''), status: String(t?.status || '') })) : [],
    owed: payers.map((p) => ({ payerId: p.id, name: p.name, amount: billTotal(lines.filter((l) => l.payerId === p.id)) })),
    unassigned: billTotal(lines.filter((l) => !l.payerId)),
    createdAt: iso(d.createdAt), sentAt: iso(d.sentAt),
    web: linkState(d) ? { state: linkState(d)!, links: billSlots(d).map((s) => { const p = s.payerId ? payers.find((x) => x.id === s.payerId) : payers[0]; return { payerId: s.payerId, name: p?.name || '', phone: p?.phone || '', amount: s.amount, url: `https://www.palmeraexp.com/pay/${s.w.token}`, state: slotState(d, s.w), guest: s.w.guest ? { name: String(s.w.guest.name), phone: String(s.w.guest.phone) } : null } }) } : null,
  }
}

async function load(billId: string) {
  if (!/^[A-Za-z0-9_-]{6,40}$/.test(billId)) throw new BillError('that bill does not exist', 404)
  const ref = adminDb().collection(COL).doc(billId)
  const snap = await ref.get()
  if (!snap.exists) throw new BillError('that bill does not exist', 404)
  return { ref, d: snap.data()! }
}
const audit = (kind: string, by: string, extra: Record<string, unknown>) => adminDb().collection('admin_actions').add({ kind, by, at: new Date(), ...extra }).catch(() => {})

/** Bills reach the people paying only once the apps can show them. */
export async function billsLive(): Promise<boolean> {
  const snap = await adminDb().collection('config').doc('features').get()
  return snap.data()?.billsLive === true
}

/** The bank account a payer transfers to (config/bankDetails, read by the app's server). */
export async function getBankDetails(): Promise<BankDetails> {
  const d = (await adminDb().collection('config').doc('bankDetails').get()).data() || {}
  const t = (v: unknown, n: number) => String(v ?? '').trim().slice(0, n)
  return { accountName: t(d.accountName, 120), bankName: t(d.bankName, 120), iban: t(d.iban, 60), rib: t(d.rib, 60), swift: t(d.swift, 20), note: t(d.note, 300) }
}
export async function setBankDetails(input: Record<string, unknown>, by: string): Promise<BankDetails> {
  const t = (v: unknown, n: number) => String(v ?? '').trim().slice(0, n)
  const next: BankDetails = { accountName: t(input.accountName, 120), bankName: t(input.bankName, 120), iban: t(input.iban, 60), rib: t(input.rib, 60), swift: t(input.swift, 20), note: t(input.note, 300) }
  await adminDb().collection('config').doc('bankDetails').set({ ...next, updatedAt: FieldValue.serverTimestamp(), updatedBy: by })
  audit('bank_details_set', by, {})
  return next
}

/** Whether payers may choose bank transfer on a bill (Jordan, Dec 21 #57): off
 *  until it works end to end. config/features.billsBankTransfer; absent = off. */
export async function bankTransferLive(): Promise<boolean> {
  return (await adminDb().collection('config').doc('features').get()).data()?.billsBankTransfer === true
}
export async function setBankTransferLive(on: boolean, by: string): Promise<boolean> {
  await adminDb().collection('config').doc('features').set({ billsBankTransfer: on }, { merge: true })
  audit('bills_bank_transfer_set', by, { on })
  return on
}

/** Palmera turns sending on once the apps can show and collect a bill. */
export async function setBillsLive(on: boolean, by: string): Promise<boolean> {
  await adminDb().collection('config').doc('features').set({ billsLive: on }, { merge: true })
  audit('bills_sending_set', by, { on })
  return on
}

export async function createBill(args: { companyId: string; by: string; input: BillInput }): Promise<BillView> {
  const db = adminDb()
  const co = await db.collection('companies').doc(args.companyId).get()
  if (!co.exists) throw new BillError('that business does not exist', 404)
  const clean = cleanBill(args.input)
  const now = new Date()
  const number = `PB-${String(now.getUTCFullYear()).slice(2)}${String(now.getUTCMonth() + 1).padStart(2, '0')}-${randomBytes(3).toString('hex').toUpperCase()}`
  const ref = db.collection(COL).doc()
  const doc = { ...clean, number, companyId: args.companyId, providerId: String(co.data()?.providerId || ''), companyName: String(co.data()?.name || ''), currency: 'XOF',
    total: billTotal(clean.lines), paidTotal: 0, status: 'draft' as BillStatus, revisionOf: null, createdBy: args.by,
    createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp(), sentAt: null, cancelledAt: null }
  await ref.set(doc)
  audit('bill_created', args.by, { billId: ref.id, companyId: args.companyId })
  return view(ref.id, { ...doc, createdAt: null })
}

/** Change a bill. Free while nobody has paid; after the first payment the
 *  amounts are fixed and a correction is a new bill. */
export async function updateBill(args: { billId: string; by: string; input: BillInput }): Promise<BillView> {
  const { ref, d } = await load(args.billId)
  if (d.status === 'cancelled') throw new BillError('a cancelled bill cannot be changed')
  if ((Number(d.paidTotal) || 0) > 0 || d.status === 'part_paid' || d.status === 'paid') throw new BillError('someone has already paid on this bill, so it can no longer be changed')
  await releaseBill(args.billId)
  const clean = cleanBill({ guests: d.guests, instalments: d.instalments, title: d.title, startDate: d.startDate, endDate: d.endDate, dueDate: d.dueDate, experienceId: d.experienceId, note: d.note, payers: d.payers, lines: d.lines, ...Object.fromEntries(Object.entries(args.input).filter(([, v]) => v !== undefined)) })
  const patch = { ...clean, total: billTotal(clean.lines), updatedAt: FieldValue.serverTimestamp() }
  await ref.update(patch)
  if (linkState(d) === 'waiting') await relinkBill(args.billId, args.by)
  audit('bill_updated', args.by, { billId: args.billId })
  return getBill(args.billId)
}

export async function sendBill(args: { billId: string; by: string }): Promise<BillView> {
  const { ref, d } = await load(args.billId)
  if (d.status !== 'draft') throw new BillError(d.status === 'cancelled' ? 'a cancelled bill cannot be sent' : 'this bill was already sent')
  if (Number(d.paidTotal) > 0) throw new BillError('someone has already paid by link, so the others pay by their link too')
  const v = view(args.billId, d)
  if (!v.lines.length || v.total <= 0) throw new BillError('add at least one line with a price before sending')
  if (!v.payers.length) throw new BillError('add at least one person who pays before sending')
  const noPhone = v.payers.filter((p) => !p.phone)
  if (noPhone.length) throw new BillError(`a phone number is needed to reach ${noPhone.map((p) => p.name).join(', ')}`)
  if (!(await billsLive())) throw new BillError('Bills cannot be sent yet: the app update that shows them is not live. The bill is saved as a draft.', 409)
  // Paid by its links or in the app, never both: sending closes the links.
  await releaseBill(args.billId)
  await ref.update({ status: 'sent', ...(d.webLink ? { 'webLink.cancelledAt': new Date() } : {}), sentAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() })
  audit('bill_sent', args.by, { billId: args.billId })
  return getBill(args.billId)
}

export async function cancelBill(args: { billId: string; by: string }): Promise<BillView> {
  const { ref, d } = await load(args.billId)
  if (d.status === 'cancelled') return view(args.billId, d)
  if ((Number(d.paidTotal) || 0) > 0 || d.status === 'part_paid' || d.status === 'paid') throw new BillError('someone has already paid on this bill. Cancelling it means refunds, which Palmera handles: write to support.')
  await releaseBill(args.billId)
  await ref.update({ status: 'cancelled', cancelledAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() })
  audit('bill_cancelled', args.by, { billId: args.billId })
  return view(args.billId, { ...d, status: 'cancelled' })
}

/** Attach the business's own facture (PDF), or take it off with `buf: null`. */
export async function setBillPdf(args: { billId: string; by: string; buf: Buffer | null }): Promise<BillView> {
  const { ref, d } = await load(args.billId)
  if (d.status === 'cancelled') throw new BillError('a cancelled bill cannot be changed')
  let pdfUrl: string | null = null
  if (args.buf) {
    if (args.buf.length === 0 || args.buf.length > MAX_UPLOAD_BYTES) throw new BillError('that file is too large (4 MB at most)', 413)
    if (!args.buf.subarray(0, 1024).includes('%PDF-')) throw new BillError('only a PDF can be attached to a bill', 415)
    const owner = String(d.providerId || 'unassigned').replace(/[^A-Za-z0-9_-]/g, '') || 'unassigned'
    pdfUrl = await storeImage(`partners/${owner}/bills/${args.billId}_${randomBytes(6).toString('hex')}.pdf`, args.buf, 'application/pdf')
  }
  await ref.update({ pdfUrl, updatedAt: FieldValue.serverTimestamp() })
  audit(pdfUrl ? 'bill_pdf_attached' : 'bill_pdf_removed', args.by, { billId: args.billId })
  return view(args.billId, { ...d, pdfUrl })
}

/** Which business a bill belongs to (for access checks). */
export async function billCompany(billId: string): Promise<string> { const { d } = await load(billId); return String(d.companyId || '') }

export async function getBill(billId: string): Promise<BillView> { const { d } = await load(billId); return view(billId, d) }

export async function listBills(companyId?: string): Promise<BillView[]> {
  const col = adminDb().collection(COL)
  const snap = await (companyId ? col.where('companyId', '==', companyId) : col).limit(200).get()
  return snap.docs.map((x) => view(x.id, x.data())).sort((a, b) => (b.createdAt || '9').localeCompare(a.createdAt || '9'))
}
