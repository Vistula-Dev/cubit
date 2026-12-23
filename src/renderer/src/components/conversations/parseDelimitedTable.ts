export function parseDelimitedTable(value: string, delimiter: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  for (let index = 0; index < value.length && rows.length < 100; index++) {
    const char = value[index]
    if (char === '"') {
      if (quoted && value[index + 1] === '"') {
        cell += '"'
        index++
      } else quoted = !quoted
    } else if (char === delimiter && !quoted) {
      row.push(cell)
      cell = ''
    } else if ((char === '\n' || char === '\r') && !quoted) {
      if (char === '\r' && value[index + 1] === '\n') index++
      rows.push([...row, cell])
      row = []
      cell = ''
    } else cell += char
  }
  if (rows.length < 100 && (cell || row.length)) rows.push([...row, cell])
  return rows
}
