// The task table's sort (plan 7.7.2): the columns sort in the order they were clicked. A click on
// a column that does not sort yet adds it after the others, ascending; the next click turns it
// descending, the one after takes it out. Values that are missing go last in both directions, and
// rows equal on every key keep the list's own order.

export const TABLE_COLUMNS = ['title', 'project', 'blocked', 'due', 'start', 'reminder', 'estimate', 'priority', 'flag'] as const
export type TableColumn = (typeof TABLE_COLUMNS)[number]

export interface TableSortKey {
  column: TableColumn
  desc: boolean
}

export function nextSortKeys(keys: readonly TableSortKey[], column: TableColumn): TableSortKey[] {
  const index = keys.findIndex((key) => key.column === column)
  if (index < 0) return [...keys, { column, desc: false }]
  if (!keys[index].desc) return keys.map((key, i) => (i === index ? { column, desc: true } : key))
  return keys.filter((_, i) => i !== index)
}

export type TableValue = string | number | null

export function sortTable<T>(rows: readonly T[], keys: readonly TableSortKey[], valueOf: (row: T, column: TableColumn) => TableValue): T[] {
  if (keys.length === 0) return [...rows]
  const indexed = rows.map((row, index) => ({ row, index }))
  indexed.sort((a, b) => {
    for (const key of keys) {
      const x = valueOf(a.row, key.column)
      const y = valueOf(b.row, key.column)
      if (x === y) continue
      if (x === null) return 1
      if (y === null) return -1
      const order = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), undefined, { sensitivity: 'base', numeric: true })
      if (order !== 0) return key.desc ? -order : order
    }
    return a.index - b.index
  })
  return indexed.map(({ row }) => row)
}
