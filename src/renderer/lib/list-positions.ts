/**
 * A project's own list as far as its order goes: the positions of its open tasks in its list view,
 * which no other request states (docs/cross-app-semantics-v1.md section 12.7, "Reading positions").
 * The lists that gather tasks from projects (Today, Upcoming, Anytime, a label, Flagged, custom
 * lists) show their rows by it and plan a drop in it.
 */
import type { QueryClient } from '@tanstack/react-query'
import { api } from './api'
import { fetchProjectViewsOrThrow } from './subtask-positions'
import type { ListedTask, PositionUpdate } from './reorder-positions'

export interface ListPositions {
  /** The project's list view; null when it has none, and then nothing can be reordered. */
  viewId: number | null
  /** Its open tasks, subtasks and tasks no list on screen shows included. */
  tasks: ListedTask[]
  /**
   * Tasks that were listed and are not any more. One completed here stays on screen for a moment and
   * keeps its place by it.
   */
  left: Array<Pick<ListedTask, 'id' | 'position'>>
}

export const LIST_POSITIONS_KEY = 'list-positions'
export const listPositionsKey = (projectId: number) => [LIST_POSITIONS_KEY, projectId] as const

/** How long positions are trusted before a list that opens reads them again. */
const STALE_MS = 5 * 60_000
/** A refresh of the window (focus, every five minutes) reads those older than this again. */
const REFRESH_MIN_AGE_MS = 60_000
/** How many tasks that left a list are remembered. */
const MAX_LEFT = 50
/** Requests at a time: Anytime can need every project. */
const MAX_PARALLEL = 4

let running = 0
const waiting: Array<() => void> = []

async function inTurn<T>(work: () => Promise<T>): Promise<T> {
  if (running >= MAX_PARALLEL) await new Promise<void>((resolve) => waiting.push(resolve))
  else running++
  try {
    return await work()
  } finally {
    const next = waiting.shift()
    // The next one takes this place over, so the count stays right.
    if (next) next()
    else running--
  }
}

/** The tasks that were listed before and are not now, the latest last. */
export function tasksThatLeft(previous: ListPositions | undefined, listed: readonly ListedTask[]): ListPositions['left'] {
  if (!previous) return []
  const now = new Set(listed.map((task) => task.id))
  return [...previous.left, ...previous.tasks.map(({ id, position }) => ({ id, position }))]
    .filter((task) => !now.has(task.id))
    .slice(-MAX_LEFT)
}

/** The query of one project's positions. */
export function listPositionsQuery(qc: QueryClient, projectId: number) {
  return {
    queryKey: listPositionsKey(projectId),
    staleTime: STALE_MS,
    queryFn: () => inTurn(async (): Promise<ListPositions> => {
      const views = await qc.fetchQuery({
        queryKey: ['project-views', projectId],
        queryFn: () => fetchProjectViewsOrThrow(projectId),
        staleTime: Infinity,
      })
      const previous = qc.getQueryData<ListPositions>(listPositionsKey(projectId))
      const viewId = views.find((view) => view.view_kind === 'list')?.id
      if (viewId === undefined) return { viewId: null, tasks: [], left: [] }
      const result = await api.fetchViewTaskPositions(projectId, viewId, {
        filter: 'done = false',
        per_page: 1000,
        expand_subtasks: false,
        keep_nested_subtasks: true,
      })
      if (!result.success) throw new Error(result.error)
      const tasks = result.data.map((task) => ({ id: task.id, position: task.position ?? 0, due_date: task.due_date }))
      return { viewId, tasks, left: tasksThatLeft(previous, tasks) }
    }),
  }
}

/** The list with the given positions written. */
export function withPositions(listed: ListPositions, updates: readonly PositionUpdate[]): ListPositions {
  const positions = new Map(updates.map((update) => [update.taskId, update.position]))
  if (!listed.tasks.some((task) => positions.has(task.id))) return listed
  return { ...listed, tasks: listed.tasks.map((task) => (positions.has(task.id) ? { ...task, position: positions.get(task.id)! } : task)) }
}

/** The project's positions are read again, now when a list shows them, else with the next one that does. */
export function invalidateListPositions(qc: QueryClient, projectId: number): void {
  void qc.invalidateQueries({ queryKey: listPositionsKey(projectId) })
}

/** The positions read in one list view. Another project may be reading its own for the first time. */
const ofView = (viewId: number) => ({
  queryKey: [LIST_POSITIONS_KEY],
  predicate: (query: { state: { data?: unknown } }) => (query.state.data as ListPositions | undefined)?.viewId === viewId,
})

/** The positions read in this view changed on the server. */
export function invalidateViewPositions(qc: QueryClient, viewId: number): void {
  void qc.invalidateQueries(ofView(viewId))
}

/** The positions of this view are written now: an answer still on its way holds the old ones. */
export function cancelViewPositions(qc: QueryClient, viewId: number): void {
  void qc.cancelQueries(ofView(viewId))
}

/** The window is refreshed: another device may have reordered a project. What was just read stays. */
export function refreshListPositions(qc: QueryClient, now: number = Date.now()): void {
  void qc.invalidateQueries({
    queryKey: [LIST_POSITIONS_KEY],
    predicate: (query) => now - query.state.dataUpdatedAt >= REFRESH_MIN_AGE_MS,
  })
}
