// A business's own client list, as it comes out of Excel, a CSV file or a
// paste (Jordan, #70): rows in, clean people out. Pure.

export interface ClientIn { name: string; phone: string; email: string }
export interface ClientRec extends ClientIn { id: string; lastInviteAt?: number | null }

const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim()
export const cleanEmail = (v: unknown): string => {
  const e = String(v ?? '').trim().replace(/^mailto:/i, '').replace(/^<|>$/g, '').toLowerCase()
  return e.length <= 200 && /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;.]{2,}$/.test(e) ? e : ''
}
/** "+221771234567", or '' when the number cannot be told for sure. Nine
 *  digits starting with 7 or 3 are Senegalese; a shorter foreign number
 *  without its country code is left out, never guessed. */
export const cleanPhone = (v: unknown): string => {
  let s = String(v ?? '').trim().replace(/^tel:/i, '').split(/[/;,]/)[0].trim()
  if (/^\d(\.\d+)?e\+?\d+$/i.test(s)) s = Number(s).toFixed(0)       // Excel's 7.71234567E8
  s = s.replace(/^(\d+)\.0+$/, '$1')
  if (!/^\+?[\d\s().\-\u00a0]+$/.test(s)) return ''
  const plus = s.startsWith('+')
  let d = s.replace(/\D/g, '')
  if (!plus && d.length === 9 && /^[73]/.test(d)) return `+221${d}`
  const intl = plus || d.startsWith('00')
  if (d.startsWith('00')) d = d.slice(2)
  return d.length >= (intl ? 8 : 11) && d.length <= 15 && !d.startsWith('0') ? `+${d}` : ''
}
const cleanName = (v: unknown) => String(v ?? '').replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80)

/** CSV or a paste from a spreadsheet: comma, semicolon or tab, quotes allowed. */
export function parseCsv(raw: string, maxRows = 5000): string[][] {
  const s = raw.replace(/^\ufeff/, '')
  const head = s.split(/\r?\n/, 5).join('\n')
  const count = (c: string) => head.split(c).length - 1
  const sep = count('\t') ? '\t' : count(';') > count(',') ? ';' : ','
  const rows: string[][] = []
  let row: string[] = [], cell = '', quoted = false
  const endCell = () => { row.push(cell.trim()); cell = '' }
  const endRow = () => { endCell(); if (row.some(Boolean)) rows.push(row); row = [] }
  for (let i = 0; i < s.length && rows.length < maxRows; i++) {
    const c = s[i]
    if (quoted) { if (c !== '"') cell += c; else if (s[i + 1] === '"') { cell += '"'; i++ } else quoted = false }
    else if (c === '"' && !cell.trim()) { quoted = true; cell = '' }
    else if (c === sep) endCell()
    else if (c === '\n') endRow()
    else if (c !== '\r') cell += c
  }
  if ((cell || row.length) && rows.length < maxRows) endRow()
  return rows
}

type Field = 'first' | 'last' | 'name' | 'phone' | 'email'
const fieldOf = (h: string): Field | null => {
  const s = plain(h).replace(/[_\-.:*]+/g, ' ').replace(/\s+/g, ' ').trim()
  if (/mail|courriel/.test(s)) return 'email'
  if (/\btel|phone|mobile|portable|whatsapp|\bgsm\b|\bcell|numero|^number$/.test(s)) return 'phone'
  if (/prenom|first ?name|given ?name/.test(s) && !/\bnom\b/.test(s)) return 'first'
  if (/nom de famille|last ?name|surname|family ?name/.test(s)) return 'last'
  if (/\bnom\b|\bname\b|^client|^customer|^guest|^invite/.test(s)) return 'name'
  return null
}

/** People from rows. With a header row its columns are used; without one,
 *  each cell is told apart by what is in it. `skipped` had no phone or email. */
export function rowsToClients(rows: string[][]): { clients: ClientIn[]; skipped: number } {
  const looksLikeData = (r: string[]) => r.some((c) => cleanEmail(c) || cleanPhone(c))
  let start = 0, map: (Field | null)[] | null = null
  for (let i = 0; i < Math.min(rows.length, 6) && !looksLikeData(rows[i]); i++) {
    const f = rows[i].map(fieldOf)
    if (f.includes('phone') || f.includes('email')) { map = f; start = i + 1; break }
  }
  const clients: ClientIn[] = []
  let skipped = 0
  for (const r of rows.slice(start)) {
    const col = (f: Field) => (map ? r.filter((_, i) => map![i] === f) : [])
    const rest = map ? r.filter((_, i) => !map![i]) : r
    const email = [...col('email'), ...rest].map(cleanEmail).find(Boolean) ?? ''
    const phone = [...col('phone'), ...rest].map(cleanPhone).find(Boolean) ?? ''
    if (!email && !phone) { skipped++; continue }
    const first = col('first')[0] ?? '', last = col('last')[0] ?? '', name = col('name')[0] ?? ''
    const named = first || last ? [first, last || name].filter(Boolean).join(' ') : name
    clients.push({ name: cleanName(named || (map ? '' : r.find((c) => /\p{L}/u.test(c) && !cleanEmail(c)) ?? '')), phone, email })
  }
  return { clients, skipped }
}

/** Join new people to a list. The same email is the same person. The same
 *  phone is too, unless both have a different email (a family sharing one
 *  number). What is already filled in is kept. */
export function mergeClients<T extends ClientRec>(list: T[], incoming: ClientIn[], make: (c: ClientIn) => T): { list: T[]; added: number; duplicates: number; changed: Set<string>; removed: Set<string> } {
  const out = new Map(list.map((c) => [c.id, { ...c }])), byEmail = new Map<string, string>(), byPhone = new Map<string, Set<string>>()
  const index = (c: ClientIn & { id: string }) => {
    if (c.email) byEmail.set(c.email, c.id)
    if (c.phone) byPhone.set(c.phone, (byPhone.get(c.phone) ?? new Set()).add(c.id))
  }
  out.forEach(index)
  const same = (a: ClientIn, b: ClientIn) => !a.email || !b.email || a.email === b.email
  const samePhone = (c: ClientIn, not = '') => (c.phone ? [...(byPhone.get(c.phone) ?? [])].map((id) => out.get(id)).find((x): x is T => !!x && x.id !== not && x.phone === c.phone && same(x, c)) : undefined)
  const changed = new Set<string>(), removed = new Set<string>()
  let added = 0, duplicates = 0
  for (const c of incoming) {
    const hit = (c.email ? out.get(byEmail.get(c.email) ?? '') : undefined) ?? samePhone(c)
    if (!hit) { const n = make(c); if (out.has(n.id)) { duplicates++; continue } out.set(n.id, n); index(n); changed.add(n.id); added++; continue }
    duplicates++
    const fill = (from: ClientIn) => (['name', 'phone', 'email'] as const).forEach((k) => { if (!hit[k] && from[k]) { hit[k] = from[k]; changed.add(hit.id) } })
    fill(c); index(hit)
    // The new line may show that two people already on the list are one.
    for (let twin = samePhone(hit, hit.id); twin; twin = samePhone(hit, hit.id)) {
      fill(twin); index(hit)
      if ((twin.lastInviteAt ?? 0) > (hit.lastInviteAt ?? 0)) hit.lastInviteAt = twin.lastInviteAt
      out.delete(twin.id); changed.delete(twin.id); changed.add(hit.id)
      if (list.some((x) => x.id === twin!.id)) removed.add(twin.id); else added--
    }
  }
  return { list: [...out.values()], added, duplicates, changed, removed }
}
