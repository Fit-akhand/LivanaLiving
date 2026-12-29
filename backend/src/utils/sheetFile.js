// Reads and writes simple sheets (.xlsx and .csv) without a library. Only what the residents sheet needs:
// text and numbers from the first page. Formulas give their saved result; anything else in the file is ignored.
import zlib from 'node:zlib'

const MAX_PART = 8 * 1024 * 1024 // one part of the file, opened
const MAX_ROWS = 2000
const MAX_COLUMNS = 40

const bad = (message) => Object.assign(new Error(message), { statusCode: 400 })
const NOT_A_SHEET = 'This file cannot be read. Save it again as .xlsx or .csv.'

/* ------------------------------------------------------------------- zip */

const unzip = (buffer) => {
  let end = buffer.length - 22
  while (end >= 0 && buffer.readUInt32LE(end) !== 0x06054b50) end -= 1
  if (end < 0) throw bad(NOT_A_SHEET)
  const parts = new Map()
  let at = buffer.readUInt32LE(end + 16)
  for (let i = buffer.readUInt16LE(end + 10); i > 0; i -= 1) {
    if (buffer.readUInt32LE(at) !== 0x02014b50) throw bad(NOT_A_SHEET)
    const [nameSize, extraSize, noteSize] = [28, 30, 32].map((o) => buffer.readUInt16LE(at + o))
    parts.set(buffer.toString('utf8', at + 46, at + 46 + nameSize), {
      method: buffer.readUInt16LE(at + 10), size: buffer.readUInt32LE(at + 20), start: buffer.readUInt32LE(at + 42),
    })
    at += 46 + nameSize + extraSize + noteSize
  }
  return (name) => {
    const part = parts.get(name)
    if (!part) return null
    const from = part.start + 30 + buffer.readUInt16LE(part.start + 26) + buffer.readUInt16LE(part.start + 28)
    const data = buffer.subarray(from, from + part.size)
    if (part.method === 0) return data.toString('utf8')
    if (part.method !== 8) throw bad(NOT_A_SHEET)
    // The limit stops a small file that opens into a huge one.
    return zlib.inflateRawSync(data, { maxOutputLength: MAX_PART }).toString('utf8')
  }
}

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
const crc32 = (data) => {
  let c = 0xffffffff
  for (const byte of data) c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

const zip = (files) => {
  const [bodies, index] = [[], []]
  let at = 0
  for (const [name, text] of Object.entries(files)) {
    const [title, raw] = [Buffer.from(name), Buffer.from(text)]
    const data = zlib.deflateRawSync(raw)
    // The same 26 bytes stand in the file's own header and in the index at the end.
    const facts = Buffer.alloc(26)
    facts.writeUInt16LE(20, 0)
    facts.writeUInt16LE(0x0800, 2)
    facts.writeUInt16LE(8, 4)
    facts.writeUInt16LE(0x21, 8) // 1 January 1980
    facts.writeUInt32LE(crc32(raw), 10)
    facts.writeUInt32LE(data.length, 14)
    facts.writeUInt32LE(raw.length, 18)
    facts.writeUInt16LE(title.length, 22)
    const place = Buffer.alloc(14)
    place.writeUInt32LE(at, 10)
    const body = Buffer.concat([Buffer.from([0x50, 0x4b, 3, 4]), facts, title, data])
    index.push(Buffer.concat([Buffer.from([0x50, 0x4b, 1, 2, 20, 0]), facts, place, title]))
    bodies.push(body)
    at += body.length
  }
  const list = Buffer.concat(index)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(index.length, 8)
  end.writeUInt16LE(index.length, 10)
  end.writeUInt32LE(list.length, 12)
  end.writeUInt32LE(at, 16)
  return Buffer.concat([...bodies, list, end])
}

/* ------------------------------------------------------------------- xml */

const ENTITIES = { lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' }
const plain = (text) => text.replace(/&(?:#x([\da-f]+)|#(\d+)|(lt|gt|quot|apos|amp));/gi, (all, hex, dec, name) => {
  if (name) return ENTITIES[name.toLowerCase()]
  const code = hex ? parseInt(hex, 16) : Number(dec)
  return code <= 0x10ffff ? String.fromCodePoint(code) : ''
})
const safe = (text) => String(text).replace(/[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
// Some programs write <x:row> for <row>.
const bare = (xml) => xml.replace(/<(\/?)[A-Za-z][\w.-]*:/g, '<$1')
const attribute = (tag, name) => tag.match(new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`))?.slice(1).find((v) => v !== undefined)
// All the text inside, leaving out the reading help some Asian texts carry.
const textOf = (xml) => [...xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '').matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => plain(m[1])).join('')

const columnIndex = (ref) => [...ref.replace(/[^A-Z]/gi, '').toUpperCase()].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1
const columnName = (i) => (i >= 26 ? columnName(Math.floor(i / 26) - 1) : '') + String.fromCharCode(65 + (i % 26))

/* ------------------------------------------------------------------ read */

const readXlsx = (buffer) => {
  const part = unzip(buffer)
  const book = bare(part('xl/workbook.xml') || '')
  const first = book.match(/<sheet\s[^>]*>/)?.[0]
  if (!first) throw bad(NOT_A_SHEET)
  const link = [...bare(part('xl/_rels/workbook.xml.rels') || '').matchAll(/<Relationship\s[^>]*>/g)].map((m) => m[0])
    .find((tag) => attribute(tag, 'Id') === attribute(first, '[A-Za-z]+:id'))
  const target = (link && attribute(link, 'Target')) || 'worksheets/sheet1.xml'
  const sheet = bare(part(target.startsWith('/') ? target.slice(1) : `xl/${target}`) || '')
  if (!sheet) throw bad(NOT_A_SHEET)
  const words = [...bare(part('xl/sharedStrings.xml') || '').matchAll(/<si(?:\s[^>]*)?>([\s\S]*?)<\/si>/g)].map((m) => textOf(m[1]))
  const old = /<workbookPr\s[^>]*date1904\s*=\s*["'](1|true)["']/.test(book)

  const rows = []
  for (const row of sheet.matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
    const line = Number(attribute(row[1], 'r')) || (rows.at(-1)?.line || 0) + 1
    const cells = []
    let next = 0
    for (const cell of (row[2] || '').matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const ref = attribute(cell[1], 'r')
      const column = ref ? columnIndex(ref) : next
      next = column + 1
      if (column < 0 || column >= MAX_COLUMNS) continue
      const type = attribute(cell[1], 't')
      const value = cell[2]?.match(/<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/)?.[1]
      if (type === 'inlineStr') cells[column] = textOf(cell[2] || '')
      else if (value === undefined) continue
      else if (type === 's') cells[column] = words[Number(value)] ?? ''
      else if (type && type !== 'n') cells[column] = plain(value)
      else cells[column] = Number(value)
    }
    rows.push({ line, cells: Array.from(cells, (c) => c ?? '') })
    if (rows.length > MAX_ROWS) throw bad('This sheet is too long.')
  }
  return { rows, old }
}

const readCsv = (buffer) => {
  const utf16 = buffer[0] === 0xff && buffer[1] === 0xfe
  const text = buffer.toString(utf16 ? 'utf16le' : 'utf8').replace(/^\uFEFF/, '')
  const top = text.split(/\r?\n/, 1)[0]
  const comma = [',', ';', '\t'].sort((a, b) => top.split(b).length - top.split(a).length)[0]
  const rows = []
  let [cells, cell, quoted, line, start] = [[], '', false, 1, 1]
  const endRow = () => {
    rows.push({ line: start, cells: [...cells, cell].slice(0, MAX_COLUMNS) })
    if (rows.length > MAX_ROWS) throw bad('This sheet is too long.')
    cells = []
    cell = ''
  }
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i]
    if (c === '\n') line += 1
    if (quoted) {
      if (c !== '"') cell += c
      else if (text[i + 1] === '"') { cell += '"'; i += 1 } else quoted = false
    } else if (c === '"' && !cell) quoted = true
    else if (c === comma) { cells.push(cell); cell = '' } else if (c === '\n') { endRow(); start = line } else if (c !== '\r') cell += c
  }
  if (cell || cells.length) endRow()
  return { rows, old: false }
}

// Rows of the first page: { line, cells } where a cell is text or a number. `old`: dates count from 1904.
export const readSheet = (buffer) => {
  if (buffer.length > 3 && buffer.readUInt32LE(0) === 0x04034b50) {
    try {
      return readXlsx(buffer)
    } catch (error) {
      throw error.statusCode ? error : bad(NOT_A_SHEET)
    }
  }
  if (buffer.length > 3 && buffer.readUInt32BE(0) === 0xd0cf11e0) throw bad('This is an old Excel file, or it has a password. Save it as .xlsx without a password.')
  if (buffer.includes(0) && !(buffer[0] === 0xff && buffer[1] === 0xfe)) throw bad(NOT_A_SHEET)
  return readCsv(buffer)
}

/* ----------------------------------------------------------------- write */

const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const PACKAGE = 'http://schemas.openxmlformats.org/package/2006'

// pages: [{ name, widths, rows: [[text]], choices: [{ column, options }], blankRows }]. The first row is the heading.
// Every cell is kept as text, so a date or a mobile number stays exactly as it was typed.
export const writeSheet = (pages) => {
  const page = ({ widths, rows, choices = [], blankRows = 0, numbers = false }) => {
    const all = [...rows, ...Array.from({ length: blankRows }, () => widths.map(() => ''))]
    const body = all.map((cells, r) => `<row r="${r + 1}">${cells.map((value, c) => {
      const at = `r="${columnName(c)}${r + 1}" s="${r ? 1 : 2}"`
      // Amounts that can be added up in the sheet.
      if (numbers && typeof value === 'number') return `<c r="${columnName(c)}${r + 1}" s="0"><v>${value}</v></c>`
      return value === '' || value == null ? `<c ${at}/>` : `<c ${at} t="inlineStr"><is><t xml:space="preserve">${safe(value)}</t></is></c>`
    }).join('')}</row>`).join('')
    const lists = choices.map(({ column, options }) => `<dataValidation type="list" allowBlank="1" sqref="${columnName(column)}2:${columnName(column)}${all.length}"><formula1>"${safe(options.join(','))}"</formula1></dataValidation>`)
    return `${HEAD}<worksheet xmlns="${MAIN}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" style="1" customWidth="1"/>`).join('')}</cols><sheetData>${body}</sheetData>${lists.length ? `<dataValidations count="${lists.length}">${lists.join('')}</dataValidations>` : ''}</worksheet>`
  }
  const each = (make) => pages.map((p, i) => make(p, i + 1)).join('')
  return zip({
    '[Content_Types].xml': `${HEAD}<Types xmlns="${PACKAGE}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${each((_, n) => `<Override PartName="/xl/worksheets/sheet${n}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`)}</Types>`,
    '_rels/.rels': `${HEAD}<Relationships xmlns="${PACKAGE}/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml': `${HEAD}<workbook xmlns="${MAIN}" xmlns:r="${REL}"><sheets>${each((p, n) => `<sheet name="${safe(p.name)}" sheetId="${n}" r:id="rId${n}"/>`)}</sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `${HEAD}<Relationships xmlns="${PACKAGE}/relationships">${each((_, n) => `<Relationship Id="rId${n}" Type="${REL}/worksheet" Target="worksheets/sheet${n}.xml"/>`)}<Relationship Id="rId${pages.length + 1}" Type="${REL}/styles" Target="styles.xml"/></Relationships>`,
    'xl/styles.xml': `${HEAD}<styleSheet xmlns="${MAIN}"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="49" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="49" fontId="1" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"/></cellXfs></styleSheet>`,
    ...Object.fromEntries(pages.map((p, i) => [`xl/worksheets/sheet${i + 1}.xml`, page(p)])),
  })
}
