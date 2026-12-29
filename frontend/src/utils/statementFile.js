// Reads a bank statement (.xlsx, .csv, or the web-page .xls some banks give) on this device. Only the day,
// amount, direction and transaction numbers of each line are ever sent; the bank's words stay here.
import { parseCsv } from './bankStatement.js'

export const MAX_LINES = 1000
const NOT_READ = 'This file cannot be read. Download it again from net banking as Excel (.xlsx) or CSV.'

/* ------------------------------------------------------------- the file */

const xmlText = (text) => text.replace(/&(?:#x([\da-f]+)|#(\d+)|(lt|gt|quot|apos|amp|nbsp));/gi, (all, hex, dec, name) =>
  (name ? { lt: '<', gt: '>', quot: '"', apos: "'", amp: '&', nbsp: ' ' }[name.toLowerCase()] : String.fromCodePoint(Math.min(0x10ffff, hex ? parseInt(hex, 16) : Number(dec)))))
const attribute = (tag, name) => tag.match(new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`))?.slice(1).find((v) => v !== undefined)
const inside = (xml) => [...xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => xmlText(m[1])).join('')
const columnOf = (ref) => [...ref.replace(/[^A-Z]/gi, '').toUpperCase()].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1

const inflate = async (bytes) => {
  if (typeof DecompressionStream === 'undefined') throw new Error('This phone cannot open Excel files here. Use the CSV file instead.')
  return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text()
}
const unzip = (bytes) => {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let end = bytes.length - 22
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end -= 1
  if (end < 0) throw new Error(NOT_READ)
  const parts = new Map()
  let at = view.getUint32(end + 16, true)
  for (let i = view.getUint16(end + 10, true); i > 0; i -= 1) {
    const [name, extra, note] = [28, 30, 32].map((o) => view.getUint16(at + o, true))
    parts.set(new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + name)), { method: view.getUint16(at + 10, true), size: view.getUint32(at + 20, true), start: view.getUint32(at + 42, true) })
    at += 46 + name + extra + note
  }
  return async (name) => {
    const part = parts.get(name)
    if (!part) return ''
    const from = part.start + 30 + view.getUint16(part.start + 26, true) + view.getUint16(part.start + 28, true)
    const data = bytes.subarray(from, from + part.size)
    const text = part.method === 0 ? new TextDecoder().decode(data) : await inflate(data)
    return text.replace(/<(\/?)[A-Za-z][\w.-]*:/g, '<$1')
  }
}
const readXlsx = async (bytes) => {
  const part = unzip(bytes)
  const book = await part('xl/workbook.xml')
  const first = book.match(/<sheet\s[^>]*>/)?.[0]
  const link = [...(await part('xl/_rels/workbook.xml.rels')).matchAll(/<Relationship\s[^>]*>/g)].map((m) => m[0]).find((tag) => first && attribute(tag, 'Id') === attribute(first, '[A-Za-z]+:id'))
  const target = (link && attribute(link, 'Target')) || 'worksheets/sheet1.xml'
  const sheet = await part(target.startsWith('/') ? target.slice(1) : `xl/${target}`)
  if (!sheet) throw new Error(NOT_READ)
  const words = [...(await part('xl/sharedStrings.xml')).matchAll(/<si(?:\s[^>]*)?>([\s\S]*?)<\/si>/g)].map((m) => inside(m[1]))
  return [...sheet.matchAll(/<row\b[^>]*?(?:\/>|>([\s\S]*?)<\/row>)/g)].map((row) => {
    const cells = []
    for (const cell of (row[1] || '').matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const ref = attribute(cell[1], 'r')
      const type = attribute(cell[1], 't')
      const value = cell[2]?.match(/<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/)?.[1]
      const at = ref ? columnOf(ref) : cells.length
      if (type === 'inlineStr') cells[at] = inside(cell[2] || '')
      else if (value === undefined) cells[at] = ''
      else if (type === 's') cells[at] = words[Number(value)] ?? ''
      else cells[at] = type && type !== 'n' ? xmlText(value) : Number(value)
    }
    return Array.from(cells, (c) => c ?? '')
  })
}
const readTable = (html) => [...html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)].map((row) => [...row[1].matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((cell) => xmlText(cell[1].replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim()))

export const readRows = async (file) => {
  const bytes = new Uint8Array(await file.arrayBuffer())
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) return readXlsx(bytes)
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf) throw new Error('This is an old Excel file, or it has a password. Open it, save it as .xlsx without a password, and choose it again.')
  if (bytes[0] === 0x25 && bytes[1] === 0x50) throw new Error('This is a PDF. Download the statement as Excel or CSV.')
  const text = new TextDecoder(bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' : 'utf-8').decode(bytes)
  if (/<table[\s>]/i.test(text)) return readTable(text)
  // Some banks name a tab-separated file .xls.
  const top = text.split(/\r?\n/).slice(0, 40).join('\n')
  const mark = ['\t', ';', '|'].find((m) => top.split(m).length > 20 && top.split(m).length > top.split(',').length)
  return mark ? text.split(/\r?\n/).map((l) => l.split(mark).map((c) => c.replace(/^"|"$/g, '').trim())) : parseCsv(text)
}

/* ------------------------------------------------------------ the lines */

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
// Days as Indian banks write them: 05/12/26, 05-12-2026, 05 Dec 2026, 2026-12-05, or an Excel day number.
export const dayFrom = (value) => {
  if (typeof value === 'number' || /^\d{5}(\.\d+)?$/.test(String(value))) {
    const n = Number(value)
    return n > 30000 && n < 80000 ? new Date(Math.round((Math.floor(n) - 25569) * 86400000)).toISOString().slice(0, 10) : null
  }
  const text = String(value || '').trim()
  let y, m, d
  let found = text.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/)
  if (found) [, y, m, d] = found.map(Number)
  else if ((found = text.match(/^(\d{1,2})[-/. ](\d{1,2})[-/. ](\d{4}|\d{2})(?!\d)/))) [, d, m, y] = found.map(Number)
  else if ((found = text.match(/^(\d{1,2})[-/. ]?([A-Za-z]{3})[A-Za-z]*[-/., ]*(\d{4}|\d{2})(?!\d)/))) { d = Number(found[1]); m = MONTHS.indexOf(found[2].toLowerCase()) + 1; y = Number(found[3]) }
  if (!found || !m) return null
  if (y < 100) y += 2000
  const day = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
  const real = new Date(`${day}T00:00:00Z`)
  return !Number.isNaN(real.getTime()) && real.toISOString().slice(0, 10) === day ? day : null
}
const money = (value) => {
  if (typeof value === 'number') return { amount: value }
  const text = String(value ?? '').trim()
  const n = Number(text.replace(/(?:rs\.?|inr|₹|,|\s|\(|\)|[cd]r\.?$|^\+)/gi, ''))
  if (!text || !Number.isFinite(n)) return { amount: 0 }
  return { amount: /^\(.*\)$/.test(text) ? -n : n, side: text.match(/([cd])r\.?$/i)?.[1].toLowerCase() }
}

const enough = (text) => text.replace(/\D/g, '').length >= 6
// Transaction numbers on a line: at least 6 digits, capitals, no zeros in front. A mobile number, a bank
// branch code (IFSC) and an account number that is marked as one are nobody's transaction number.
export const refsFrom = (reference, narration) => {
  const own = String(reference ?? '').toUpperCase().split(/[^0-9A-Z]+/)
  const words = String(narration ?? '').toUpperCase()
    .replace(/[\w.+-]+@[\w.-]*/g, ' ') // UPI IDs and e-mails: often a mobile number
    .replace(/\b(?:A\/?C|ACCOUNT|ACCT)\b[\s.:#-]*(?:NO|NUMBER)?[\s.:#-]*[0-9X*]+/g, ' ')
    .split(/[^0-9A-Z]+/)
    .filter((w) => !/^(?:91)?[6-9]\d{9}$/.test(w) && !/^X+\d+$/.test(w))
  const all = [...own, ...words].filter((w) => !/^[A-Z]{4}0[0-9A-Z]{6}$/.test(w)).map((w) => w.replace(/^0+/, '')).filter((w) => enough(w) && w.length <= 40)
  return [...new Set(all)].slice(0, 4)
}

const HEAD = {
  day: /^(txn|tran|transaction|trans|posting|post|value)?[\s.]*(date|dt)\b/, words: /narration|description|particulars|remarks|details/, ref: /ref|chq|cheque|utr|transaction id|tran id|instrument/,
  out: /withdraw|debit|paid out|amount out/, in: /deposit|credit|paid in|amount in/, amount: /amount/, side: /^(dr|cr)\s*[/|-]\s*(cr|dr)|^type$|transaction type|cr\/dr|dr\/cr/,
}
const find = (head, rule, skip = []) => head.findIndex((h, i) => rule.test(h) && !skip.includes(i))

// Rows of the file -> [{ day, amount, out, refs, words }] in the order of the file.
export const linesFrom = (rows) => {
  const heads = rows.map((r) => r.map((c) => String(c ?? '').replace(/\s+/g, ' ').trim().toLowerCase()))
  const top = heads.findIndex((h) => find(h, HEAD.day) >= 0 && (find(h, HEAD.words) >= 0 || find(h, HEAD.ref) >= 0) && (find(h, HEAD.amount) >= 0 || (find(h, HEAD.out) >= 0 && find(h, HEAD.in) >= 0)))
  if (top < 0) throw new Error('The headings of this statement were not found. Choose the file as the bank gave it, without changing it.')
  const h = heads[top]
  const side = find(h, HEAD.side)
  const [moneyOut, moneyIn] = [find(h, HEAD.out, [side]), find(h, HEAD.in, [side])]
  const col = { day: h.findIndex((x) => HEAD.day.test(x) && !/^value/.test(x)), words: find(h, HEAD.words), ref: find(h, HEAD.ref, [find(h, HEAD.words)]), amount: find(h, HEAD.amount, [moneyOut, moneyIn]) }
  if (col.day < 0) col.day = find(h, HEAD.day)
  const lines = []
  for (const row of rows.slice(top + 1)) {
    const day = dayFrom(row[col.day])
    if (!day) continue
    let amount = 0
    let out = false
    if (moneyOut >= 0 && moneyIn >= 0) {
      const [gone, came] = [money(row[moneyOut]).amount, money(row[moneyIn]).amount]
      amount = Math.abs(gone) || Math.abs(came)
      out = Math.abs(gone) > 0
    } else {
      const at = col.amount >= 0 ? col.amount : Math.max(moneyOut, moneyIn)
      const found = money(row[at])
      const said = found.side || String(row[side] ?? '').trim().toLowerCase()[0]
      if (!said && found.amount >= 0 && side < 0) throw new Error('This statement does not say which money came in and which went out. Choose another format in net banking.')
      amount = Math.abs(found.amount)
      out = found.amount < 0 || said === 'd' || said === 'w'
    }
    if (!(amount > 0)) continue
    lines.push({ day, amount: Math.round(amount * 100) / 100, out, refs: refsFrom(row[col.ref], row[col.words]), words: String(row[col.words] ?? '').replace(/\s+/g, ' ').trim() })
  }
  if (!lines.length) throw new Error('No money lines were found in this file.')
  if (lines.length > MAX_LINES) throw new Error(`This file has ${lines.length.toLocaleString('en-IN')} lines. At most 1,000 can be read at a time: download fewer days.`)
  return lines
}

export const summaryOf = (lines) => {
  const days = lines.map((l) => l.day).sort()
  const sum = (out) => Math.round(lines.filter((l) => l.out === out).reduce((t, l) => t + l.amount, 0) * 100) / 100
  return { from: days[0], to: days.at(-1), count: lines.length, moneyIn: sum(false), moneyOut: sum(true) }
}

/* ---------------------------------------------------------- the bank's words */

// Shown beside each line until the app is closed. Never saved and never sent.
const said = new Map()
const lineKey = (account, l, n) => `${account}|${[l.day, l.out ? 'out' : 'in', l.amount.toFixed(2), [...l.refs].sort().join(',')].join('|')}|${n}`
export const rememberWords = (account, lines) => {
  const seen = new Map()
  for (const l of lines) {
    const base = lineKey(account, l, '')
    const n = seen.get(base) || 0
    seen.set(base, n + 1)
    if (l.words) said.set(lineKey(account, l, n), l.words)
  }
}
export const wordsOf = (key) => said.get(key) || null
