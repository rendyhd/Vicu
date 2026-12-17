import { beforeEach, describe, expect, it } from 'vitest'
import type { CollisionDetection } from '@dnd-kit/core'
import { taskListCollisions } from '../task-drop-targets'
import { useReorderStore } from '@/stores/reorder-store'
import type { TaskOrderKey } from '../../../shared/task-order'
import { DUE_DATE_SORT } from '../../../shared/gathered-order'
import type { Task } from '../vikunja-types'

const H = 40
const DUE = '2026-12-16T22:59:59Z'
const LATER = '2026-12-17T22:59:59Z'
const task = (id: number, due: string | null): Task => ({ id, title: `T${id}`, due_date: due, position: id * 100, project_id: 1 }) as Task
const rect = (top: number, height: number) => ({ top, bottom: top + height, left: 0, right: 600, width: 600, height })

/** What a drag of `dragged` over a column of 40 px rows lands on with the pointer at `y`. */
function landing(tasks: Task[], dragged: Task, y: number, { sortable = true, fromParent = false } = {}): string | null {
  const rects = new Map<string, ReturnType<typeof rect>>()
  const containers: unknown[] = []
  const add = (id: string, data: object, box: ReturnType<typeof rect>) => {
    rects.set(id, box)
    containers.push({ id, key: id, disabled: false, data: { current: data }, rect: { current: box }, node: { current: null } })
  }
  tasks.forEach((row, index) => {
    // A row whose list does not reorder has its own droppable off.
    if (sortable) add(`task-${row.id}`, { type: 'task', task: row, sortable: true }, rect(index * H, H))
    if (row.id !== dragged.id) add(`nest-${row.id}`, { type: 'task-nest', task: row }, rect(index * H + H / 4, H / 2))
  })
  const initial = rect(Math.max(0, tasks.findIndex((row) => row.id === dragged.id)) * H, H)
  const args = {
    active: { id: `task-${dragged.id}`, data: { current: { type: 'task', task: dragged } }, rect: { current: { initial, translated: initial } } },
    collisionRect: initial,
    droppableRects: rects,
    droppableContainers: containers,
    pointerCoordinates: { x: 50, y },
  } as unknown as Parameters<CollisionDetection>[0]
  return (taskListCollisions(args, fromParent)[0]?.id as string | undefined) ?? null
}

function show(tasks: Task[], order: TaskOrderKey = 'due_date_first') {
  useReorderStore.getState().setReorderContext(7, tasks, order)
}

beforeEach(() => {
  useReorderStore.getState().setReorderContext(null, [])
  useReorderStore.getState().clearSectionContexts()
  for (const key of ['a', 'b']) useReorderStore.getState().setGatheredList(key, null)
})

describe('taskListCollisions', () => {
  it('takes the edge of a row with the same due date as its place, and the middle as its parent', () => {
    const tasks = [task(1, DUE), task(2, DUE), task(3, DUE)]
    show(tasks)
    expect(landing(tasks, tasks[2], 45)).toBe('task-2')
    expect(landing(tasks, tasks[2], 60)).toBe('nest-2')
    expect(landing(tasks, tasks[2], 5)).toBe('task-1')
  })

  it('never makes a subtask at the edge of a row the order keeps apart', () => {
    const tasks = [task(1, DUE), task(2, LATER), task(3, null)]
    show(tasks)
    for (const y of [1, 5, 35, 39, 41, 45, 72, 78]) expect(landing(tasks, tasks[2], y) ?? 'none', `y ${y}`).not.toMatch(/nest/)
    expect(landing(tasks, tasks[2], 5)).toBeNull()
    expect(landing(tasks, tasks[2], 20)).toBe('nest-1')
  })

  it('never makes a subtask at the edge of a row in a list that does not reorder', () => {
    const tasks = [task(1, DUE), task(2, DUE), task(3, DUE)]
    for (const y of [1, 5, 35, 39, 41, 45, 72, 78]) expect(landing(tasks, tasks[2], y, { sortable: false }), `y ${y}`).toBeNull()
    expect(landing(tasks, tasks[2], 60, { sortable: false })).toBe('nest-2')
  })

  it('lets every row take every other in Manual', () => {
    const tasks = [task(1, DUE), task(2, LATER), task(3, null)]
    show(tasks, 'manual')
    expect(landing(tasks, tasks[2], 5)).toBe('task-1')
    expect(landing(tasks, tasks[2], 45)).toBe('task-2')
  })

  it('lets a task of another list in at any row', () => {
    const tasks = [task(1, DUE), task(2, LATER)]
    show(tasks)
    const other = task(9, null)
    useReorderStore.getState().setSectionReorderContext(2, 8, [other])
    expect(landing(tasks, other, 5)).toBe('task-1')
  })

  it('takes a row of a gathered list beside one of its project and date only (section 12.7)', () => {
    const tasks = [task(1, DUE), task(2, DUE), task(3, LATER), { ...task(4, DUE), project_id: 2 }]
    // The project that was open before still has its list here; the list on screen goes first.
    show(tasks, 'manual')
    const order = { sort: DUE_DATE_SORT, orderOf: () => 'manual' as const, titleOf: String }
    useReorderStore.getState().setGatheredList('a', { tasks, order })
    expect(landing(tasks, tasks[0], 45)).toBe('task-2')
    expect(landing(tasks, tasks[0], 118)).toBeNull()
    expect(landing(tasks, tasks[0], 125)).toBeNull()
    // Nor a task of another group, by day or by section.
    const other = task(9, DUE)
    useReorderStore.getState().setGatheredList('b', { tasks: [other], order })
    expect(landing(tasks, other, 45)).toBeNull()
    expect(landing(tasks, other, 60)).toBe('nest-2')
  })

  it('leaves a nested row under its parent when the pointer is over no row', () => {
    const tasks = [task(1, DUE), task(2, DUE)]
    show(tasks)
    expect(landing(tasks, task(9, null), 200, { fromParent: true })).toBeNull()
  })
})
