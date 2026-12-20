import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  MAX_ANCESTORS,
  OPEN_REQUEST_MIN_WAIT_MS,
  OPEN_REQUEST_QUIET_MS,
  OPEN_REQUEST_TTL_MS,
  ancestorsOf,
  openRequestDecision,
  openTaskInApp,
  routeForTask,
  withRevealed,
  type OpenTaskDeps,
} from '../open-task'
import { useSelectionStore } from '@/stores/selection-store'
import type { Task } from '../vikunja-types'

const task = (overrides: Record<string, unknown> = {}) => ({ id: 42, project_id: 9, done: false, ...overrides }) as unknown as Task
const childOf = (id: number, parent: number | null, extra: Record<string, unknown> = {}) =>
  task({ id, ...(parent === null ? {} : { related_tasks: { parenttask: [{ id: parent }] } }), ...extra })

const resetSelection = (state: Record<string, unknown> = {}) =>
  useSelectionStore.setState({
    expandedTaskId: null,
    focusedTaskId: null,
    openRequest: null,
    revealedTaskIds: new Set(),
    scrollToTaskId: null,
    openedSubtasks: [],
    ...state,
  })

describe('routeForTask (F5)', () => {
  it('opens a task of the inbox project in the inbox', () => {
    expect(routeForTask(task({ project_id: 5 }), 5)).toEqual({ to: '/inbox' })
  })

  it('opens a task of another project in that project', () => {
    expect(routeForTask(task({ project_id: 9 }), 5)).toEqual({ to: '/project/$projectId', params: { projectId: '9' } })
  })

  it('opens a completed task in the logbook, where completed tasks are listed', () => {
    expect(routeForTask(task({ done: true }), 5)).toEqual({ to: '/logbook' })
  })

  it('does not take every task for an inbox task when no inbox project is configured', () => {
    expect(routeForTask(task({ project_id: 0 }), 0)).toEqual({ to: '/project/$projectId', params: { projectId: '0' } })
  })
})

describe('ancestorsOf: the parents a list may show a subtask inside (rendyhd/Vicu#80)', () => {
  it('reads the parents up to the top, outermost first', async () => {
    const tasks = new Map([[2, childOf(2, 1)], [1, childOf(1, null)]])
    const fetchTask = vi.fn(async (id: number) => ({ success: true as const, data: tasks.get(id)! }))
    expect(await ancestorsOf(fetchTask, childOf(3, 2))).toEqual([1, 2])
  })

  it('has none for a task without a parent, and reads nothing', async () => {
    const fetchTask = vi.fn()
    expect(await ancestorsOf(fetchTask, childOf(3, null))).toEqual([])
    expect(fetchTask).not.toHaveBeenCalled()
  })

  it('keeps what it found when a read fails', async () => {
    const fetchTask = vi.fn(async () => ({ success: false as const, error: 'Not found' }))
    expect(await ancestorsOf(fetchTask, childOf(3, 2))).toEqual([2])
  })

  it('stops at a loop and after the limit', async () => {
    const looping = vi.fn(async (id: number) => ({ success: true as const, data: childOf(id, id === 2 ? 3 : 2) }))
    expect(await ancestorsOf(looping, childOf(3, 2))).toEqual([2])

    const deep = vi.fn(async (id: number) => ({ success: true as const, data: childOf(id, id - 1) }))
    const chain = await ancestorsOf(deep, childOf(100, 99))
    expect(chain).toHaveLength(MAX_ANCESTORS)
    expect(chain[chain.length - 1]).toBe(99)
  })
})

describe('openTaskInApp (F5): Quick find, a clicked reminder or Quick View "open in app" shows the task in the main window', () => {
  let fetchTask: ReturnType<typeof vi.fn>
  let navigate: ReturnType<typeof vi.fn>
  let notify: ReturnType<typeof vi.fn>
  const deps = (): OpenTaskDeps => ({
    fetchTask: fetchTask as unknown as OpenTaskDeps['fetchTask'],
    inboxProjectId: async () => 5,
    navigate: navigate as unknown as OpenTaskDeps['navigate'],
    notify: notify as unknown as OpenTaskDeps['notify'],
  })

  beforeEach(() => {
    resetSelection()
    fetchTask = vi.fn(async () => ({ success: true as const, data: task() }))
    navigate = vi.fn()
    notify = vi.fn()
  })

  it('looks the task up, goes to its list and asks that list to open it', async () => {
    await openTaskInApp(deps(), 42)

    expect(fetchTask).toHaveBeenCalledWith(42)
    expect(navigate).toHaveBeenCalledWith({ to: '/project/$projectId', params: { projectId: '9' } })
    expect(useSelectionStore.getState().openRequest).toMatchObject({ id: 42, ancestors: [], task: { id: 42 } })
    expect([...useSelectionStore.getState().revealedTaskIds]).toEqual([42])
  })

  it('names the parents of a subtask, so a parent row can open it', async () => {
    fetchTask.mockImplementation(async (id: number) => ({ success: true, data: id === 42 ? childOf(42, 7) : childOf(7, null) }))
    await openTaskInApp(deps(), 42)
    expect(useSelectionStore.getState().openRequest).toMatchObject({ id: 42, ancestors: [7] })
    expect([...useSelectionStore.getState().revealedTaskIds].sort()).toEqual([42, 7].sort())
  })

  it('goes to the inbox for an inbox task', async () => {
    fetchTask.mockResolvedValue({ success: true, data: task({ project_id: 5 }) })
    await openTaskInApp(deps(), 42)
    expect(navigate).toHaveBeenCalledWith({ to: '/inbox' })
  })

  it('says so, and goes nowhere, when the task cannot be fetched', async () => {
    fetchTask.mockResolvedValue({ success: false, error: 'Not found', statusCode: 404 })

    await openTaskInApp(deps(), 42)

    expect(navigate).not.toHaveBeenCalled()
    expect(useSelectionStore.getState().openRequest).toBeNull()
    expect(notify).toHaveBeenCalledWith(expect.stringContaining('Could not open the task'))
  })

  it.each([0, -3, 1.5, Number.NaN, '12', null, undefined])('ignores an id that is not a task id: %s', async (bad) => {
    await openTaskInApp(deps(), bad as unknown as number)
    expect(fetchTask).not.toHaveBeenCalled()
    expect(navigate).not.toHaveBeenCalled()
  })

  it('a second request replaces the first', async () => {
    await openTaskInApp(deps(), 42)
    fetchTask.mockResolvedValue({ success: true, data: task({ id: 43 }) })
    await openTaskInApp(deps(), 43)
    expect(useSelectionStore.getState().openRequest?.id).toBe(43)
    expect([...useSelectionStore.getState().revealedTaskIds]).toEqual([43])
  })

  it('records targetPathname and does nothing when isActive returns false after fetch', async () => {
    await openTaskInApp(deps(), 42)
    expect(useSelectionStore.getState().openRequest?.targetPathname).toBe('/project/9')

    resetSelection()
    navigate.mockClear()
    let active = true
    fetchTask.mockImplementation(async () => {
      active = false
      return { success: true as const, data: task({ id: 99, project_id: 5 }) }
    })
    await openTaskInApp({ ...deps(), isActive: () => active }, 99)
    expect(navigate).not.toHaveBeenCalled()
    expect(useSelectionStore.getState().openRequest).toBeNull()
  })
})

describe('selection store: a row on screen takes the request (F5, rendyhd/Vicu#80)', () => {
  beforeEach(() => resetSelection({ expandedTaskId: 7, focusedTaskId: 7 }))

  it("the task's own row expands it, focuses it and brings it into view", () => {
    useSelectionStore.getState().requestOpenTask(42)
    useSelectionStore.getState().openRequestedTask(42)

    expect(useSelectionStore.getState()).toMatchObject({ expandedTaskId: 42, focusedTaskId: 42, openRequest: null, scrollToTaskId: 42 })
  })

  it("a parent's row opens the subtasks down to the requested one under it", () => {
    useSelectionStore.getState().requestOpenTask(42, { ancestors: [1, 2] })
    useSelectionStore.getState().openRequestedTask(1)

    expect(useSelectionStore.getState()).toMatchObject({
      expandedTaskId: 42,
      focusedTaskId: 42,
      openRequest: null,
      scrollToTaskId: 42,
      openedSubtasks: [{ parentId: 1, id: 2 }, { parentId: 2, id: 42 }],
    })
  })

  it('the nearest parent opens only the last step', () => {
    useSelectionStore.getState().requestOpenTask(42, { ancestors: [1, 2] })
    useSelectionStore.getState().openRequestedTask(2)
    expect(useSelectionStore.getState().openedSubtasks).toEqual([{ parentId: 2, id: 42 }])
  })

  it('does nothing for a row the request does not name, so another row cannot take it', () => {
    useSelectionStore.getState().requestOpenTask(42, { ancestors: [1] })
    useSelectionStore.getState().openRequestedTask(43)
    expect(useSelectionStore.getState()).toMatchObject({ expandedTaskId: 7, focusedTaskId: 7, openRequest: { id: 42 } })
  })

  it('keeps the requested task and its parents listed after the request is taken, until the view is left', () => {
    useSelectionStore.getState().requestOpenTask(42, { ancestors: [1] })
    useSelectionStore.getState().openRequestedTask(42)
    expect([...useSelectionStore.getState().revealedTaskIds].sort()).toEqual([1, 42])
    useSelectionStore.getState().clearRevealed()
    expect(useSelectionStore.getState().revealedTaskIds.size).toBe(0)
  })

  it('clearOpenRequest drops a request that is still waiting, and only that one', () => {
    useSelectionStore.getState().requestOpenTask(42)
    useSelectionStore.getState().clearOpenRequest(41)
    expect(useSelectionStore.getState().openRequest?.id).toBe(42)
    useSelectionStore.getState().clearOpenRequest(42)
    expect(useSelectionStore.getState().openRequest).toBeNull()
  })
})

describe('withRevealed: a list keeps a requested task through its filters', () => {
  const all = [{ id: 1 }, { id: 2 }, { id: 3 }]

  it('adds the requested task back in its place', () => {
    expect(withRevealed(all, [all[0], all[2]], new Set([2]))).toEqual(all)
  })

  it('is the filtered list itself when nothing requested was left out', () => {
    const kept = [all[0]]
    expect(withRevealed(all, kept, new Set())).toBe(kept)
    expect(withRevealed(all, kept, new Set([1]))).toBe(kept)
    expect(withRevealed(all, kept, new Set([9]))).toBe(kept)
  })
})

describe('openRequestDecision: when a request no row took opens its task in a card', () => {
  it('waits at first, even when nothing is loading', () => {
    expect(openRequestDecision(OPEN_REQUEST_MIN_WAIT_MS - 1, OPEN_REQUEST_QUIET_MS * 10)).toBe('wait')
  })

  it('waits while the app is still loading', () => {
    expect(openRequestDecision(OPEN_REQUEST_MIN_WAIT_MS * 3, 0)).toBe('wait')
    expect(openRequestDecision(OPEN_REQUEST_MIN_WAIT_MS * 3, OPEN_REQUEST_QUIET_MS - 1)).toBe('wait')
  })

  it('opens the card once the list has settled without taking it', () => {
    expect(openRequestDecision(OPEN_REQUEST_MIN_WAIT_MS, OPEN_REQUEST_QUIET_MS)).toBe('card')
  })

  it('opens the card after the longest wait, however busy the app is', () => {
    expect(openRequestDecision(OPEN_REQUEST_TTL_MS, 0)).toBe('card')
  })
})
