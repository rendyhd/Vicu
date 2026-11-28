import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  doneLayout,
  findSubtasks,
  movedId,
  orderSubtasks,
  orderViewOf,
  planDoneToEnd,
  planSortAZ,
  planSubtaskMove,
  readSubtaskOrder,
  sortSubtasks,
  titleCompare,
  type ShownSubtask,
} from '../subtask-order'

type Plan = { order: number[]; writes: Array<{ id: number; position: number }>; clearLegacy: boolean }

const fixture = JSON.parse(readFileSync(join(process.cwd(), 'test-fixtures', 'cross-app-semantics-v1.json'), 'utf8')) as {
  subtaskOrder: {
    orderView: Array<{ name: string; views: Array<{ id: number; view_kind: string; position: number }>; expect: number | null }>
    sort: Array<{ name: string; subtasks: Array<{ id: number; position: number | null }>; legacy?: unknown; expect: number[] }>
    legacy: Array<{ name: string; order: unknown; ids: number[]; expect: number[] }>
    move: Array<{ name: string; list: ShownSubtask[]; id: number; to: number; legacy?: boolean; expect: Plan | null }>
    sortAZ: Array<{ name: string; list: Array<ShownSubtask & { title: string }>; legacy?: boolean; expect: Plan }>
    doneToEnd: Array<{ name: string; list: Array<ShownSubtask & { done: boolean }>; legacy?: boolean; expect: Plan }>
    done: Array<{ name: string; items: Array<{ id: number; done: boolean }>; setting: unknown; held: number[]; expect: { main: number[]; rest: number[] } }>
    find: Array<{ name: string; subtasks: Array<{ id: number; title: string; done: boolean }>; text: string; expect: number[] }>
  }
}
const vectors = fixture.subtaskOrder

describe('subtask lists (contract section 19)', () => {
  describe('orderView', () => {
    for (const v of vectors.orderView) it(v.name, () => expect(orderViewOf(v.views)).toBe(v.expect))
  })

  describe('sort', () => {
    for (const v of vectors.sort) {
      it(v.name, () => {
        const shown = orderSubtasks(v.subtasks, (item) => item.position, v.legacy ?? null)
        expect(shown.map((item) => item.id)).toEqual(v.expect)
      })
    }
  })

  describe('legacy', () => {
    for (const v of vectors.legacy) {
      it(v.name, () => {
        const items = v.ids.map((id) => ({ id }))
        expect(sortSubtasks(items, readSubtaskOrder(v.order)).map((item) => item.id)).toEqual(v.expect)
      })
    }
  })

  describe('move', () => {
    for (const v of vectors.move) {
      it(v.name, () => expect(planSubtaskMove(v.list, v.id, v.to, v.legacy ?? false)).toEqual(v.expect))
    }
  })

  describe('sortAZ', () => {
    for (const v of vectors.sortAZ) {
      it(v.name, () => expect(planSortAZ(v.list, titleCompare('en'), v.legacy ?? false)).toEqual(v.expect))
    }
  })

  describe('doneToEnd', () => {
    for (const v of vectors.doneToEnd) {
      it(v.name, () => expect(planDoneToEnd(v.list, v.legacy ?? false)).toEqual(v.expect))
    }
  })

  describe('done', () => {
    for (const v of vectors.done) it(v.name, () => expect(doneLayout(v.items, v.setting, v.held)).toEqual(v.expect))
  })

  describe('find', () => {
    for (const v of vectors.find) it(v.name, () => expect(findSubtasks(v.subtasks, v.text)).toEqual(v.expect))
  })

  it('moves an id by a place, and not past the ends', () => {
    expect(movedId([1, 2, 3], 2, -1)).toEqual([2, 1, 3])
    expect(movedId([1, 2, 3], 2, 1)).toEqual([1, 3, 2])
    expect(movedId([1, 2, 3], 1, -1)).toBeNull()
    expect(movedId([1, 2, 3], 3, 1)).toBeNull()
    expect(movedId([1, 2, 3], 9, 1)).toBeNull()
  })
})
