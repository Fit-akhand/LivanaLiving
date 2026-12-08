// A table as a CSV file that opens in Excel. Values starting with = + - @ are quoted as text, so a name can
// never run as a formula.
export const toCsv = (columns, rows) => {
  const cell = (value) => {
    const text = String(value ?? '')
    const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text
    return `"${safe.replaceAll('"', '""')}"`
  }
  return [columns.map(([, label]) => cell(label)).join(','), ...rows.map((row) => columns.map(([key]) => cell(row[key])).join(','))].join('\r\n')
}

export const downloadCsv = (name, columns, rows) => {
  const url = URL.createObjectURL(new Blob([`﻿${toCsv(columns, rows)}`], { type: 'text/csv;charset=utf-8' }))
  const link = Object.assign(document.createElement('a'), { href: url, download: `${name}.csv` })
  link.click()
  URL.revokeObjectURL(url)
}
