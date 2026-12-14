import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  canReorderLabels,
  isWritableLabelOrderPref,
  parseLabelOrder,
  readManualLabelOrder,
  sortLabels,
  type OrderableLabel,
} from '../label-order'

interface LabelOrderFixture {
  labels: OrderableLabel[]
  sort: Array<{ name: string; order: string; manual?: unknown[]; expect: number[] }>
  readOrder: Array<{ name: string; value: unknown; expect: string }>
  readManual: Array<{ name: string; value: unknown; expect: number[] }>
  writable: Array<{ key: string; value: unknown; expect: boolean }>
  drag: Array<{ order: string; expect: boolean }>
}

const fixture: LabelOrderFixture = JSON.parse(
  readFileSync(join(__dirname, '../../../test-fixtures/cross-app-semantics-v1.json'), 'utf8'),
).labelOrder

describe('labelOrder cross-app contract (section 26)', () => {
  it('sorts labels identically from any input order', () => {
    for (const v of fixture.sort) {
      expect(sortLabels(fixture.labels, v.order, v.manual).map((l) => l.id), v.name).toEqual(v.expect)
      expect(sortLabels([...fixture.labels].reverse(), v.order, v.manual).map((l) => l.id), `${v.name} (reversed)`).toEqual(v.expect)
    }
  })

  it('parses label_order values with fallback to title', () => {
    for (const v of fixture.readOrder) {
      expect(parseLabelOrder(v.value), v.name).toBe(v.expect)
    }
  })

  it('reads label_order.manual arrays sanitizing duplicates and invalid entries', () => {
    for (const v of fixture.readManual) {
      expect(readManualLabelOrder(v.value), v.name).toEqual(v.expect)
    }
  })

  it('validates writable synced pref values', () => {
    for (const v of fixture.writable) {
      expect(isWritableLabelOrderPref(v.key, v.value), `${v.key}=${JSON.stringify(v.value)}`).toBe(v.expect)
    }
  })

  it('only allows dragging in manual order', () => {
    for (const v of fixture.drag) {
      expect(canReorderLabels(v.order), v.order).toBe(v.expect)
    }
  })
})
