import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { blockedCount, blockersFirst, doneLookup, matchesBlocked, readBlockedCondition } from '../blocked-tasks'
import { arrangeCustomList, filterCustomList, type CustomListTask } from '../custom-list-filter'
import { canTradeInGathered, type GatheredOrder } from '../gathered-order'

// The `blockedTasks` vectors of test-fixtures/cross-app-semantics-v1.json (contract section 3.10).
// Android runs the same in `BlockedTasksFixtureTest`.

interface VectorTask {
  id: number
  title: string
  done: boolean
  blocked?: Array<{ id: number; done?: boolean }>
}

interface Block {
  tasks: VectorTask[]
  counts: Array<{ name: string; id: number; expect: number }>
  conditions: Array<{ name: string; filter: Record<string, unknown>; expect: number[] }>
  order: Array<{ name: string; rows: number[]; expect: number[]; moved: number[] }>
}

const block: Block = JSON.parse(
  readFileSync(join(process.cwd(), 'test-fixtures', 'cross-app-semantics-v1.json'), 'utf8'),
).blockedTasks

const NULL_DATE = '0001-01-01T00:00:00Z'
const tasks: Array<CustomListTask & { id: number; title: string }> = block.tasks.map((task) => ({
  id: task.id,
  title: task.title,
  done: task.done,
  project_id: 20,
  due_date: NULL_DATE,
  priority: 0,
  labels: [],
  related_tasks: task.blocked ? { blocked: task.blocked } : null,
}))
const byId = new Map(tasks.map((task) => [task.id, task]))
const doneOf = doneLookup(tasks)

describe('blockedTasks (section 3.10)', () => {
  for (const vector of block.counts) {
    it(`counts: ${vector.name}`, () => {
      expect(blockedCount(byId.get(vector.id)!, doneOf)).toBe(vector.expect)
    })
  }

  for (const vector of block.conditions) {
    it(`conditions: ${vector.name}`, () => {
      const matched = filterCustomList(tasks, { ...vector.filter }, '2026-12-20', { taskDone: doneOf })
      expect(matched.map((task) => task.id)).toEqual(vector.expect)
      // The same without a lookup: the tasks filtered are the copies.
      expect(filterCustomList(tasks, { ...vector.filter }, '2026-12-20').map((task) => task.id)).toEqual(vector.expect)
    })
  }

  for (const vector of block.order) {
    it(`order: ${vector.name}`, () => {
      const rows = vector.rows.map((id) => byId.get(id)!)
      const arranged = blockersFirst(rows, doneOf)
      expect(arranged.tasks.map((task) => task.id)).toEqual(vector.expect)
      expect([...arranged.moved].sort((a, b) => a - b)).toEqual([...vector.moved].sort((a, b) => a - b))
    })
  }

  it('reads the condition: hide and only, anything else is none', () => {
    expect(readBlockedCondition('hide')).toBe('hide')
    expect(readBlockedCondition('only')).toBe('only')
    expect(readBlockedCondition('show')).toBeNull()
    expect(readBlockedCondition('sometimes')).toBeNull()
    expect(readBlockedCondition(undefined)).toBeNull()
    expect(matchesBlocked(byId.get(1)!, 'sometimes', doneOf)).toBe(true)
  })

  it('arranges a list only with blockers_first, and its moved rows cannot be dragged', () => {
    const rows = [1, 2, 3, 4, 5, 6, 7, 8].map((id) => byId.get(id)!)
    expect(arrangeCustomList(rows, { blockers_first: false }, doneOf).tasks).toEqual(rows)
    const arranged = arrangeCustomList(rows, { blockers_first: true }, doneOf)
    expect(arranged.moved.size).toBeGreaterThan(0)
    const order: GatheredOrder = { sort: [], orderOf: () => 'manual', titleOf: () => '', moved: arranged.moved }
    const [moved] = arranged.moved
    const other = rows.find((row) => !arranged.moved.has(row.id) && !row.done)!
    expect(canTradeInGathered(order, byId.get(moved)!, other)).toBe(false)
    expect(canTradeInGathered({ ...order, moved: undefined }, byId.get(moved)!, other)).toBe(true)
  })
})
