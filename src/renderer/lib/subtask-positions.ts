/**
 * Reading the order of a task's subtasks (docs/cross-app-semantics-v1.md section 19.1): their
 * positions in the order view of the parent's project, which everyone on a shared project reads.
 * The hook (`hooks/use-subtask-positions.ts`) and the one-off readers (templates, duplicate) share
 * these requests.
 */
import { api } from './api'
import { isTempTaskId } from './pending-cache'
import type { ProjectView, Task } from './vikunja-types'
import { orderSubtasks, orderViewOf, subtaskOrderKey } from '../../shared/subtask-order'

/** What the order view says about one subtask. */
export interface SubtaskPositionEntry {
  id: number
  position: number
  created_by?: { id: number; username: string; name?: string | null } | null
}

/** The subtasks that can have a position: those in the parent's project that the server has. */
export function orderableSubtaskIds(parent: Pick<Task, 'project_id'>, subtasks: readonly Pick<Task, 'id' | 'project_id'>[]): number[] {
  return subtasks
    .filter((st) => st.project_id === parent.project_id && !isTempTaskId(st.id))
    .map((st) => st.id)
    .sort((a, b) => a - b)
}

/**
 * The order view's tasks with these ids: one request, done and open alike (a table view has no
 * filter; a list view's `done = false` hides the done ones, which then have no position). The
 * result is kept flat and whole: no subtask expansion, and nothing dropped for having a parent.
 */
export async function fetchSubtaskPositions(projectId: number, viewId: number, ids: readonly number[]): Promise<SubtaskPositionEntry[]> {
  if (ids.length === 0) return []
  const result = await api.fetchViewTaskPositions(projectId, viewId, {
    filter: `id in ${ids.join(', ')}`,
    per_page: 1000,
    expand_subtasks: false,
    keep_nested_subtasks: true,
  })
  if (!result.success) throw new Error(result.error)
  return result.data.map((task) => ({ id: task.id, position: task.position, created_by: task.created_by ?? null }))
}

export async function fetchProjectViewsOrThrow(projectId: number): Promise<ProjectView[]> {
  const result = await api.fetchProjectViews(projectId)
  if (!result.success) throw new Error(result.error)
  return result.data
}

/**
 * `subtasks` (the server's order) in the order the list shows, read once: for saving a template
 * or copying a task. Falls back to the server's order when the positions cannot be read.
 */
export async function orderedSubtasksOnce<T extends Task>(
  parent: Task,
  subtasks: readonly T[],
  prefs: Readonly<Record<string, unknown>>,
): Promise<T[]> {
  if (subtasks.length < 2 || isTempTaskId(parent.id)) return [...subtasks]
  const legacy = prefs[subtaskOrderKey(parent.id)]
  const positions = new Map<number, number>()
  try {
    const viewId = orderViewOf(await fetchProjectViewsOrThrow(parent.project_id))
    if (viewId !== null) {
      for (const entry of await fetchSubtaskPositions(parent.project_id, viewId, orderableSubtaskIds(parent, subtasks))) {
        positions.set(entry.id, entry.position)
      }
    }
  } catch {
    // The server's order, as before.
  }
  return orderSubtasks(subtasks, (st) => positions.get(st.id), legacy)
}
