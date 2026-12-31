// The first sheet of an Excel file (.xlsx) as rows of text. Server only.
// Small on purpose: no formulas, styles or dates, every size capped, and
// nothing in the file is ever run or fetched.
import { inflateRawSync } from 'zlib'

const MAX_PART = 25 * 1024 * 1024
export class XlsxError extends Error {}

/** One file of the archive, by its exact name. */
function parts(buf: Buffer): (name: string) => string | null {
  let end = -1
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 65_535); i--) if (buf.readUInt32LE(i) === 0x06054b50) { end = i; break }
  if (end < 0) throw new XlsxError('not a zip')
  const at = new Map<string, { method: number; size: number; offset: number }>()
  let p = buf.readUInt32LE(end + 16)
  for (let i = 0, n = Math.min(buf.readUInt16LE(end + 10), 2000); i < n && p + 46 <= buf.length && buf.readUInt32LE(p) === 0x02014b50; i++) {
    const len = buf.readUInt16LE(p + 28)
    at.set(buf.toString('utf8', p + 46, p + 46 + len).replace(/^\//, ''), { method: buf.readUInt16LE(p + 10), size: buf.readUInt32LE(p + 20), offset: buf.readUInt32LE(p + 42) })
    p += 46 + len + buf.readUInt16LE(p + 30) + buf.readUInt16LE(p + 32)
  }
  return (name) => {
    const f = at.get(name)
    if (!f) return null
    if (buf.readUInt32LE(f.offset) !== 0x04034b50) throw new XlsxError('broken zip')
    const from = f.offset + 30 + buf.readUInt16LE(f.offset + 26) + buf.readUInt16LE(f.offset + 28)
    const raw = buf.subarray(from, from + f.size)
    const out = f.method === 8 ? inflateRawSync(raw, { maxOutputLength: MAX_PART }) : f.method === 0 ? raw : null
    if (!out) throw new XlsxError('unknown compression')
    return out.toString('utf8')
  }
}

const ENT: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }
const text = (s: string) => s.replace(/&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|(\w+));/gi, (m, h, d, n) => {
  if (n) return ENT[n] ?? m
  const c = h ? parseInt(h, 16) : Number(d)
  return c <= 0x10ffff ? String.fromCodePoint(c) : ''
})
/** Every tag in order, with the text right after it. Linear, whatever the input. */
function* tags(xml: string): Generator<{ close: boolean; name: string; attrs: string; self: boolean; after: string }> {
  for (const m of xml.matchAll(/<(\/?)(?:\w+:)?(\w+)([^<>]*)>([^<]*)/g)) yield { close: m[1] === '/', name: m[2], attrs: m[3], self: m[3].endsWith('/'), after: m[4] }
}
const attr = (attrs: string, name: string) => new RegExp(`(?:^|\\s)${name}="([^"]*)"`).exec(attrs)?.[1] ?? null
const column = (ref: string | null) => { const l = /^[A-Z]{1,3}/.exec(ref ?? '')?.[0]; return l ? [...l].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1 : -1 }

export function readXlsx(buf: Buffer, maxRows = 5000, maxCols = 60): string[][] {
  try {
    const get = parts(buf)
    const first = [...tags(get('xl/workbook.xml') ?? '')].find((t) => t.name === 'sheet' && !t.close && !/state="(very)?hidden"/i.test(t.attrs))
    const rid = first ? attr(first.attrs, '(?:\\w+:)?id') : null
    const rel = rid ? [...tags(get('xl/_rels/workbook.xml.rels') ?? '')].find((t) => t.name === 'Relationship' && attr(t.attrs, 'Id') === rid) : null
    const target = rel ? (attr(rel.attrs, 'Target') ?? '').replace(/^\/?(xl\/)?/, 'xl/') : ''
    const sheet = (target && get(target)) || get('xl/worksheets/sheet1.xml')
    if (!sheet) throw new XlsxError('no sheet')

    const shared: string[] = []
    let on = false, phonetic = false
    for (const t of tags(get('xl/sharedStrings.xml') ?? '')) {
      if (t.name === 'si' && !t.close) { shared.push(''); on = !t.self } else if (t.name === 'si') on = false
      else if (t.name === 'rPh') phonetic = !t.close && !t.self
      else if (t.name === 't' && !t.close && on && !phonetic) shared[shared.length - 1] += text(t.after)
    }
    const rows: string[][] = []
    let row: string[] | null = null, col = -1, type = '', value = ''
    for (const t of tags(sheet)) {
      if (t.name === 'row') { if (t.close || t.self) { if (row?.some(Boolean)) rows.push(row); row = null; if (rows.length >= maxRows) break } else { row = []; col = -1 } }
      else if (!row) continue
      else if (t.name === 'c' && !t.close) { const at = column(attr(t.attrs, 'r')); col = at >= 0 ? at : col + 1; type = attr(t.attrs, 't') ?? ''; value = '' }
      else if ((t.name === 'v' || t.name === 't') && !t.close) value += text(t.after)
      if (row && t.name === 'c' && t.close && col < maxCols) { while (row.length < col) row.push(''); row[col] = (type === 's' ? shared[Number(value)] ?? '' : value).trim() }
    }
    return rows
  } catch (e) { throw e instanceof XlsxError ? e : new XlsxError('unreadable') }
}
