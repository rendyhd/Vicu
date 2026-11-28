import { describe, expect, it } from 'vitest'
import { nextSortKeys, sortTable, type TableColumn } from '../table-sort'

describe('nextSortKeys', () => {
  it('sorts by a clicked column, then the other way, then not by it', () => {
    const once = nextSortKeys([], 'due')
    expect(once).toEqual([{ column: 'due', desc: false }])
    const twice = nextSortKeys(once, 'due')
    expect(twice).toEqual([{ column: 'due', desc: true }])
    expect(nextSortKeys(twice, 'due')).toEqual([])
  })

  it('adds each further column after the others, in the order clicked', () => {
    const keys = nextSortKeys(nextSortKeys(nextSortKeys([], 'priority'), 'due'), 'reminder')
    expect(keys).toEqual([{ column: 'priority', desc: false }, { column: 'due', desc: false }, { column: 'reminder', desc: false }])
    // Turning one around keeps its place; taking one out moves the later ones up.
    const turned = nextSortKeys(keys, 'due')
    expect(turned).toEqual([{ column: 'priority', desc: false }, { column: 'due', desc: true }, { column: 'reminder', desc: false }])
    expect(nextSortKeys(turned, 'due')).toEqual([{ column: 'priority', desc: false }, { column: 'reminder', desc: false }])
  })

  it('sorts rows by every key in turn', () => {
    const rows = [{ id: 1, p: 2, d: 'b' }, { id: 2, p: 1, d: 'a' }, { id: 3, p: 2, d: 'a' }, { id: 4, p: 1, d: null }]
    const valueOf = (row: (typeof rows)[number], column: TableColumn) => (column === 'priority' ? row.p : column === 'due' ? row.d : null)
    expect(sortTable(rows, [{ column: 'priority', desc: true }, { column: 'due', desc: false }], valueOf).map((row) => row.id)).toEqual([3, 1, 2, 4])
  })
})

describe('sortTable', () => {
  const rows = [
    { id: 1, due: '2026-11-20', project: 'B' },
    { id: 2, due: null, project: 'A' },
    { id: 3, due: '2026-11-13', project: 'B' },
    { id: 4, due: '2026-11-13', project: 'A' },
  ]
  const valueOf = (row: (typeof rows)[number], column: TableColumn) => (column === 'due' ? row.due : column === 'project' ? row.project : null)

  it('puts missing values last both ways and keeps ties in order', () => {
    expect(sortTable(rows, [{ column: 'due', desc: false }], valueOf).map((row) => row.id)).toEqual([3, 4, 1, 2])
    expect(sortTable(rows, [{ column: 'due', desc: true }], valueOf).map((row) => row.id)).toEqual([1, 3, 4, 2])
  })

  it('uses the second key for ties', () => {
    expect(sortTable(rows, [{ column: 'due', desc: false }, { column: 'project', desc: false }], valueOf).map((row) => row.id)).toEqual([4, 3, 1, 2])
  })
})
