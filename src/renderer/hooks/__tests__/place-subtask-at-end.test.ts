import { beforeEach, describe, expect, it, vi } from 'vitest'
import { QueryClient } from '@tanstack/react-query'

// The server as these tests see it: the parent's subtasks and their table-view positions.
const server = vi.hoisted(() => ({
  subtasks: [] as Array<{ id: number; project_id: number; title: string; done: boolean }>,
  positions: new Map<number, number>(),
  writes: [] as Array<{ id: number; view: number; position: number }>,
}))

vi.mock('@/lib/api', () => ({
  api: {
    fetchTaskById: vi.fn(async (id: number) => ({ success: true, data: { id, project_id: 7, related_tasks: { subtask: [...server.subtasks] } } })),
    fetchProjectViews: vi.fn(async () => ({
      success: true,
      data: [{ id: 70, view_kind: 'list', position: 100 }, { id: 72, view_kind: 'table', position: 300 }],
    })),
    fetchViewTaskPositions: vi.fn(async (_project: number, _view: number, params: { filter: string }) => {
      const ids = params.filter.replace('id in ', '').split(', ').map(Number)
      return { success: true, data: ids.map((id) => ({ id, position: server.positions.get(id) ?? 0, created_by: { id: 1, username: 'me' } })) }
    }),
    updateTaskPosition: vi.fn(async (id: number, view: number, position: number) => {
      server.writes.push({ id, view, position })
      server.positions.set(id, position)
      return { success: true, data: {} }
    }),
    setSyncedPreferences: vi.fn(async (values: Record<string, unknown>) => ({ values, inboxProjectId: 0 })),
  },
}))

import { placeSubtaskAtEnd } from '../use-subtask-positions'

const subtask = (id: number, project_id = 7) => ({ id, project_id, title: `t${id}`, done: false })

describe('a subtask this app made goes to the end (cross-app semantics 19.1, "New subtasks")', () => {
  let qc: QueryClient

  beforeEach(() => {
    qc = new QueryClient()
    server.subtasks = []
    server.positions = new Map()
    server.writes = []
  })

  it('moves a new subtask, which Vikunja put first, after the last one on the order view', async () => {
    server.subtasks = [subtask(1), subtask(2), subtask(3)]
    server.positions = new Map([[1, 65536], [2, 131072], [3, 512]])
    await placeSubtaskAtEnd(qc, 10, 3)
    expect(server.writes).toEqual([{ id: 3, view: 72, position: 131072 + 65536 }])
  })

  it('places several made in one go in the order they were made', async () => {
    server.subtasks = [subtask(1), subtask(2), subtask(3)]
    server.positions = new Map([[1, 65536], [2, 1024], [3, 512]])
    await Promise.all([placeSubtaskAtEnd(qc, 10, 2), placeSubtaskAtEnd(qc, 10, 3)])
    const order = [...server.positions].sort((a, b) => a[1] - b[1]).map(([id]) => id)
    expect(order).toEqual([1, 2, 3])
  })

  it('writes nothing for a subtask in another project, one already last, or one without a server id', async () => {
    server.subtasks = [subtask(1), subtask(3), subtask(2, 8)]
    server.positions = new Map([[1, 65536], [3, 131072]])
    await placeSubtaskAtEnd(qc, 10, 2)
    await placeSubtaskAtEnd(qc, 10, -4)
    server.subtasks = [subtask(1), subtask(3)]
    await placeSubtaskAtEnd(qc, 10, 3)
    expect(server.writes).toEqual([])
  })
})
