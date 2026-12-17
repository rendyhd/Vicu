import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { CustomListSortKey } from '../custom-list-sort'
import {
  canTradeInGathered,
  DUE_DATE_SORT,
  NO_SORT,
  projectsByPosition,
  sortGathered,
  type GatheredOrder,
  type GatheredTask,
} from '../gathered-order'
import type { TaskOrderKey } from '../task-order'

/**
 * The lists that gather tasks from projects (docs/cross-app-semantics-v1.md section 12.7), from the
 * `taskOrder.gathered` block of test-fixtures/cross-app-semantics-v1.json. Android runs the same
 * vectors; the drops run in src/renderer/lib/__tests__/reorder-positions.test.ts.
 */
interface ListVector { name: string; sort: CustomListSortKey[]; expect: number[]; groups: number[][] }
const { gathered } = (JSON.parse(
  readFileSync(join(process.cwd(), 'test-fixtures', 'cross-app-semantics-v1.json'), 'utf8'),
) as {
  taskOrder: {
    gathered: {
      projects: Array<{ id: number; title: string; order: TaskOrderKey }>
      tasks: Array<{ id: number; project: number; title: string; due: string | null; priority: number; position?: number; created: string }>
      lists: ListVector[]
    }
  }
}).taskOrder

const projects = new Map(gathered.projects.map((project) => [project.id, project]))
const tasks = gathered.tasks.map(({ project, due, ...fields }) => ({
  ...fields, project_id: project, due_date: due, done: false,
})) as unknown as GatheredTask[]
const orderFor = (sort: readonly CustomListSortKey[]): GatheredOrder => ({
  sort,
  orderOf: (id) => projects.get(id)!.order,
  titleOf: (id) => projects.get(id)!.title,
})
const ids = (rows: readonly GatheredTask[]) => rows.map((row) => row.id)

describe('lists that gather tasks from projects (section 12.7)', () => {
  for (const vector of gathered.lists) {
    it(vector.name, () => {
      const order = orderFor(vector.sort)
      const shown = sortGathered(tasks, order)
      expect(ids(shown)).toEqual(vector.expect)
      expect(ids(sortGathered([...tasks].reverse(), order)), 'from another start').toEqual(vector.expect)
      for (const task of shown) {
        const partners = shown.filter((other) => other.id !== task.id && canTradeInGathered(order, task, other))
        const group = vector.groups.find((entry) => entry.includes(task.id)) ?? []
        expect(ids(partners), `task ${task.id}`).toEqual(group.filter((id) => id !== task.id))
      }
    })
  }

  it('takes the positions from the projects when the rows do not state them', () => {
    const known = new Map(gathered.tasks.map((task) => [task.id, task.position]))
    const bare = tasks.map((task) => ({ ...task, position: 0 }))
    const order = orderFor(DUE_DATE_SORT)
    expect(ids(sortGathered(bare, order, (task) => known.get(task.id)))).toEqual(gathered.lists[0].expect)
  })

  it('a done task trades places with nothing', () => {
    const order = orderFor(DUE_DATE_SORT)
    const row = (id: number) => tasks.find((task) => task.id === id)!
    expect(canTradeInGathered(order, row(1), row(2))).toBe(true)
    expect(canTradeInGathered(order, { ...row(1), done: true }, row(2))).toBe(false)
    expect(canTradeInGathered(order, row(1), { ...row(2), done: true })).toBe(false)
  })
})

describe('projectsByPosition (whose positions have to be read)', () => {
  it('names the projects with rows only the position tells apart', () => {
    // Home: 1 and 2, and 4 and 5; garden: every row; home: 31 and 32, the same priority.
    expect([...projectsByPosition(tasks, orderFor(DUE_DATE_SORT))].sort()).toEqual([10, 20, 40])
    expect([...projectsByPosition(tasks, orderFor(NO_SORT))].sort()).toEqual([10, 20, 40])
    expect([...projectsByPosition(tasks, orderFor([{ sort_by: 'position', order_by: 'asc' }]))].sort()).toEqual([10, 20, 30, 40])
  })

  it('names none for rows a list or a project sorts, nor for done ones', () => {
    const order = orderFor(DUE_DATE_SORT)
    const some = (...wanted: number[]) => tasks.filter((task) => wanted.includes(task.id))
    expect(projectsByPosition(some(2, 3, 14, 11, 21, 22), order).size).toBe(0)
    expect(projectsByPosition(some(1, 2).map((task) => ({ ...task, done: task.id === 1 })), order).size).toBe(0)
    expect([...projectsByPosition(some(1, 2), order)]).toEqual([10])
  })
})
