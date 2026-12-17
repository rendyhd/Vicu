import { describe, expect, it } from 'vitest'
import { planGatheredStep } from '../gathered-step'
import type { Task } from '../vikunja-types'
import { DUE_DATE_SORT, type GatheredOrder } from '../../../shared/gathered-order'
import type { TaskOrderKey } from '../../../shared/task-order'

const DUE = '2026-12-16T22:59:59Z'
const LATER = '2026-12-17T22:59:59Z'
const task = (id: number, due: string | null = DUE, fields: Partial<Task> = {}): Task =>
  ({ id, title: `T${id}`, due_date: due, project_id: 1, priority: 0, done: false, ...fields }) as Task
const order = (projectOrder: TaskOrderKey = 'due_date_first', sort: GatheredOrder['sort'] = DUE_DATE_SORT): GatheredOrder =>
  ({ sort, orderOf: () => projectOrder, titleOf: () => 'Home' })

describe('planGatheredStep (Move up and Move down, section 12.7)', () => {
  it('trades places with the row of the same project and date', () => {
    const tasks = [task(1), task(2), task(3)]
    const up = planGatheredStep({ tasks, order: order() }, 3, 'up')
    expect(up.ok && up.displayed.map((row) => row.id)).toEqual([1, 3, 2])
    const down = planGatheredStep({ tasks, order: order() }, 1, 'down')
    expect(down.ok && down.displayed.map((row) => row.id)).toEqual([2, 1, 3])
  })

  it('goes past a row that was just completed', () => {
    const tasks = [task(1), task(2, DUE, { done: true }), task(3)]
    const up = planGatheredStep({ tasks, order: order() }, 3, 'up')
    expect(up.ok && up.displayed.map((row) => row.id)).toEqual([3, 1, 2])
    const down = planGatheredStep({ tasks, order: order() }, 1, 'down')
    expect(down.ok && down.displayed.map((row) => row.id)).toEqual([2, 3, 1])
  })

  it('says why not', () => {
    const tasks = [task(1), task(2, LATER), task(3, LATER, { project_id: 2 })]
    expect(planGatheredStep({ tasks, order: order() }, 2, 'up')).toEqual({ ok: false, toast: true, message: 'Tasks with different due dates stay in date order here.' })
    expect(planGatheredStep({ tasks, order: order() }, 1, 'up')).toEqual({ ok: false, toast: false, message: '“T1” is already first' })
    expect(planGatheredStep({ tasks, order: order() }, 2, 'down')).toEqual({ ok: false, toast: false, message: '“T2” is already last' })
    expect(planGatheredStep({ tasks, order: order('title') }, 2, 'up')).toMatchObject({ ok: false, toast: true, message: expect.stringContaining('Home is sorted by') })
    expect(planGatheredStep({ tasks, order: order('manual', [{ sort_by: 'position', order_by: 'desc' }]) }, 2, 'up')).toMatchObject({ ok: false, toast: true, message: expect.stringContaining('sorts these tasks itself') })
    expect(planGatheredStep({ tasks, order: order() }, 99, 'up')).toEqual({ ok: false, message: null, toast: false })
  })

  it('in Anytime the date order is the project\'s own', () => {
    const tasks = [task(1), task(2, LATER), task(3, null)]
    expect(planGatheredStep({ tasks, order: order('due_date_first', []) }, 2, 'up')).toMatchObject({ ok: false, toast: true, message: expect.stringContaining('Choose Manual in Sort tasks') })
    expect(planGatheredStep({ tasks, order: order('due_date_first', []) }, 3, 'up')).toMatchObject({ ok: false, toast: false })
    expect(planGatheredStep({ tasks, order: order('manual', []) }, 3, 'up')).toMatchObject({ ok: true })
  })
})
