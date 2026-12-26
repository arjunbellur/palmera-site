// The bills API, shared by the admin route and the partner route. They
// differ only in who is allowed: an admin for any business, a partner for
// the businesses they own.
//
//   GET  ?companyId=…                the business's bills, newest first
//   POST { action: create | update | send | cancel | remove_pdf, … }
//   POST multipart: billId, file     attach the facture as a PDF
import { makeBillLink, mobileMoneyLive, setMobileMoneyLive, setWebPayLive, webPayLive } from '@/lib/web-pay-server'
import { WebPayError } from '@/lib/web-pay'
import { NextRequest, NextResponse } from 'next/server'
import { BillError, billCompany, billsLive, setBillsLive, cancelBill, createBill, getBill, listBills, sendBill, setBillPdf, updateBill, getBankDetails, setBankDetails, bankTransferLive, setBankTransferLive } from '@/lib/bills'

export interface BillsCaller { by: string; admin?: boolean; allowed: (companyId: string) => Promise<boolean> }
const fail = (status: number, error: string) => NextResponse.json({ ok: false, error }, { status })
const caught = (e: unknown, what: string) => {
  if (e instanceof BillError || e instanceof WebPayError) return fail(e.status, e.message.charAt(0).toUpperCase() + e.message.slice(1))
  console.error(`bills ${what} failed:`, e)
  return fail(500, 'That did not work. Please try again.')
}

export async function billsGet(req: NextRequest, who: (req: NextRequest) => Promise<BillsCaller | null>) {
  try {
    const caller = await who(req)
    if (!caller) return fail(401, 'unauthorized')
    const companyId = req.nextUrl.searchParams.get('companyId') || ''
    if (!companyId || !(await caller.allowed(companyId))) return fail(403, 'This business is not yours to manage.')
    const [bills, live, webPay, webMobile] = await Promise.all([listBills(companyId), billsLive(), webPayLive(), mobileMoneyLive()])
    return NextResponse.json({ ok: true, bills, canSend: live, webPay, webMobile })
  } catch (e) { return caught(e, 'GET') }
}

export async function billsPost(req: NextRequest, who: (req: NextRequest) => Promise<BillsCaller | null>) {
  let action = ''
  try {
    const caller = await who(req)
    if (!caller) return fail(401, 'unauthorized')
    const { by } = caller
    const own = async (billId: string) => { if (!(await caller.allowed(await billCompany(billId)))) throw new BillError('that bill does not exist', 404) }

    if ((req.headers.get('content-type') || '').startsWith('multipart/')) {
      action = 'pdf'
      const data = await req.formData().catch(() => null)
      const file = data?.get('file'), billId = String(data?.get('billId') ?? '')
      if (!(file instanceof Blob)) return fail(400, 'No file was received.')
      await own(billId)
      return NextResponse.json({ ok: true, bill: await setBillPdf({ billId, by, buf: Buffer.from(await file.arrayBuffer()) }) })
    }
    const body = await req.json().catch(() => ({})) as Record<string, unknown>
    action = String(body.action ?? '')
    const billId = String(body.billId ?? '')
    const input = (body.bill ?? {}) as Record<string, unknown>
    if (action === 'sending') {
      if (!caller.admin) return fail(403, 'Only Palmera can change this.')
      return NextResponse.json({ ok: true, canSend: await setBillsLive(body.on === true, by) })
    }
    if (action === 'web_pay') {
      if (!caller.admin) return fail(403, 'Only Palmera can change this.')
      return NextResponse.json({ ok: true, webPay: await setWebPayLive(body.on === true, by) })
    }
    if (action === 'web_mobile') {
      if (!caller.admin) return fail(403, 'Only Palmera can change this.')
      return NextResponse.json({ ok: true, webMobile: await setMobileMoneyLive(body.on === true, by) })
    }
    if (action === 'web_link') {
      await own(billId)
      await makeBillLink(billId, by)
      return NextResponse.json({ ok: true, bill: await getBill(billId) })
    }
    if (action === 'bank') {
      if (!caller.admin) return fail(403, 'Only Palmera can change this.')
      const on = typeof body.transferOn === 'boolean' ? await setBankTransferLive(body.transferOn, by) : await bankTransferLive()
      return NextResponse.json({ ok: true, transferOn: on, bank: body.bank && typeof body.bank === 'object' ? await setBankDetails(body.bank as Record<string, unknown>, by) : await getBankDetails() })
    }
    if (action === 'create') {
      const companyId = String(body.companyId ?? '')
      if (!companyId || !(await caller.allowed(companyId))) return fail(403, 'This business is not yours to manage.')
      return NextResponse.json({ ok: true, bill: await createBill({ companyId, by, input }) })
    }
    if (!['update', 'send', 'cancel', 'remove_pdf'].includes(action)) return fail(400, 'unknown action')
    await own(billId)
    const bill = action === 'update' ? await updateBill({ billId, by, input }) : action === 'send' ? await sendBill({ billId, by })
      : action === 'cancel' ? await cancelBill({ billId, by }) : await setBillPdf({ billId, by, buf: null })
    return NextResponse.json({ ok: true, bill })
  } catch (e) { return caught(e, action || 'POST') }
}
