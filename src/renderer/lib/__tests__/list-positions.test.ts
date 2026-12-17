import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { QueryClient } from '@tanstack/react-query'
import { applyReorderToCache } from '@/hooks/use-task-mutations'
import {
  invalidateViewPositions,
  listPositionsKey,
  listPositionsQuery,
  refreshListPositions,
  tasksThatLeft,
  withPositions,
  type ListPositions,
} from '../list-positions'

const ok = (data: unknown) => ({ success: true as const, data })
const listed = (...entries: Array<[number, number]>) => entries.map(([id, position]) => ({ id, position, due_date: null }))

let qc: QueryClient
const api = { fetchProjectViews: vi.fn(), fetchViewTasks: vi.fn() }

beforeEach(() => {
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  api.fetchProjectViews.mockReset().mockImplementation(async (projectId: number) => ok([
    { id: projectId * 10 + 1, view_kind: 'kanban' },
    { id: projectId * 10, view_kind: 'list' },
  ]))
  api.fetchViewTasks.mockReset().mockResolvedValue(ok(listed([1, 100], [2, 200])))
  vi.stubGlobal('window', { api, addEventListener: () => {} })
})

afterEach(() => {
  qc.clear()
  vi.unstubAllGlobals()
})

const data = (projectId: number) => qc.getQueryData<ListPositions>(listPositionsKey(projectId))

describe('the positions of a project\'s list (section 12.7)', () => {
  it('reads the open tasks of the list view', async () => {
    expect(await qc.fetchQuery(listPositionsQuery(qc, 7))).toEqual({ viewId: 70, tasks: listed([1, 100], [2, 200]), left: [] })
    expect(api.fetchViewTasks).toHaveBeenCalledWith(7, 70, expect.objectContaining({ filter: 'done = false', keep_nested_subtasks: true }))
  })

  it('says a project has no list view', async () => {
    api.fetchProjectViews.mockResolvedValue(ok([{ id: 3, view_kind: 'kanban' }]))
    expect(await qc.fetchQuery(listPositionsQuery(qc, 7))).toEqual({ viewId: null, tasks: [], left: [] })
    expect(api.fetchViewTasks).not.toHaveBeenCalled()
  })

  it('reads a few projects at a time, also after one fails', async () => {
    let running = 0
    let most = 0
    api.fetchViewTasks.mockImplementation(async (projectId: number) => {
      most = Math.max(most, ++running)
      await new Promise((resolve) => setTimeout(resolve, 1))
      running--
      return projectId === 2 ? { success: false, error: 'no' } : ok([])
    })
    const results = await Promise.allSettled([1, 2, 3, 4, 5, 6, 7, 8, 9].map((id) => qc.fetchQuery(listPositionsQuery(qc, id))))
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(8)
    expect(most).toBe(4)
  })

  it('remembers where a task was that is not listed any more', async () => {
    await qc.fetchQuery(listPositionsQuery(qc, 7))
    api.fetchViewTasks.mockResolvedValue(ok(listed([2, 200])))
    const again = await qc.fetchQuery({ ...listPositionsQuery(qc, 7), staleTime: 0 })
    expect(again.left).toEqual([{ id: 1, position: 100 }])
    expect(tasksThatLeft(again, listed([1, 50]))).toEqual([{ id: 2, position: 200 }])
  })

  it('a move changes them with the other caches, and gives back what was there', async () => {
    await qc.fetchQuery(listPositionsQuery(qc, 7))
    const before = data(7)
    const snapshot = applyReorderToCache(qc, { taskId: 2, position: 50, renumbered: [{ taskId: 1, position: 150 }] })
    expect(data(7)?.tasks).toEqual(listed([1, 150], [2, 50]))
    expect(snapshot.previousPositionQueries).toEqual([[listPositionsKey(7), before]])
  })

  it('leaves a list without the task as it is', () => {
    const list: ListPositions = { viewId: 70, tasks: listed([1, 100]), left: [] }
    expect(withPositions(list, [{ taskId: 9, position: 1 }])).toBe(list)
  })

  it('reads a view again after a move, and older ones when the window is refreshed', async () => {
    await qc.fetchQuery(listPositionsQuery(qc, 7))
    await qc.fetchQuery(listPositionsQuery(qc, 8))
    const stale = (projectId: number) => qc.getQueryState(listPositionsKey(projectId))?.isInvalidated
    invalidateViewPositions(qc, 70)
    expect([stale(7), stale(8)]).toEqual([true, false])
    refreshListPositions(qc, Date.now() + 1_000)
    expect(stale(8)).toBe(false)
    refreshListPositions(qc, Date.now() + 61_000)
    expect(stale(8)).toBe(true)
  })
})
