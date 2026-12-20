import { t } from '../../shared/i18n'
import type { ApiResult, Task } from './vikunja-types'
import { useSelectionStore } from '@/stores/selection-store'

// "Open this task in the main window" (Quick find, the palette, a clicked reminder, Quick View's
// "open in app" and every other link to a task). The app has no page for a single task: a task is
// a row in a list that expands to its editor. So this goes to the list the task is in and asks that
// row to expand; the row does it when it appears (see `openRequest` in the selection store).
//
// A list does not always hold the task as a row of its own (rendyhd/Vicu#80): a subtask is shown in
// its parent's card, the Logbook loads its history a page at a time, and Work and Personal, Pro's
// availability and the label filter leave tasks out. So the request names the task's parents too
// (a parent's row opens the subtask under it), the lists keep a requested task through their
// filters (`withRevealed`), the Logbook looks for it, and when no row has taken the request once the
// list has settled, the task opens in a card of its own (`OpenTaskCardHost`). It never fails quietly.

export type TaskRoute =
  | { to: '/inbox' }
  | { to: '/logbook' }
  | { to: '/project/$projectId'; params: { projectId: string } }

/** A request to show a task: its row, or the row of one of its parents, answers it. */
export interface OpenRequest {
  id: number
  /** The task's parents, outermost first (a list shows a subtask inside its parent's card). */
  ancestors: readonly number[]
  /** The task as read when it was asked for, when known: a list that does not hold it can still show it. */
  task: Task | null
  /** The destination route pathname when opening navigates across views; prevents the departing view from consuming the request. */
  targetPathname?: string | null
}

/** The list a task is shown in: the logbook once it is done, the inbox for the inbox project, else its project. */
export function routeForTask(task: Pick<Task, 'project_id' | 'done'>, inboxProjectId: number): TaskRoute {
  if (task.done) return { to: '/logbook' }
  if (inboxProjectId > 0 && task.project_id === inboxProjectId) return { to: '/inbox' }
  return { to: '/project/$projectId', params: { projectId: String(task.project_id) } }
}

/** Concrete pathname of a `TaskRoute`, matching TanStack Router's `location.pathname`. */
export function pathnameForRoute(route: TaskRoute): string {
  if (route.to === '/project/$projectId') return `/project/${route.params.projectId}`
  return route.to
}

export interface OpenTaskDeps {
  fetchTask(id: number): Promise<ApiResult<Task>>
  inboxProjectId(): Promise<number>
  navigate(route: TaskRoute): void
  notify(message: string): void
  /** Optional liveness check (e.g. a link view unmounted while resolving); when false, nothing is opened or navigated. */
  isActive?: () => boolean
}

/** How many parents up a request looks: subtasks are rarely deeper, and each level is one read. */
export const MAX_ANCESTORS = 5

function parentIdOf(task: Pick<Task, 'related_tasks'>): number | null {
  const id = task.related_tasks?.parenttask?.[0]?.id
  return typeof id === 'number' && id > 0 ? id : null
}

/**
 * The task's parents, outermost first, read one level at a time. Stops at the top, at a read that
 * fails, at a loop and after `MAX_ANCESTORS`; what it found so far is still used.
 */
export async function ancestorsOf(fetchTask: OpenTaskDeps['fetchTask'], task: Task): Promise<number[]> {
  const chain: number[] = []
  const seen = new Set<number>([task.id])
  let current: Task = task
  while (chain.length < MAX_ANCESTORS) {
    const parentId = parentIdOf(current)
    if (parentId === null || seen.has(parentId)) break
    seen.add(parentId)
    chain.unshift(parentId)
    if (chain.length === MAX_ANCESTORS) break
    const result = await fetchTask(parentId)
    if (!result.success) break
    current = result.data
  }
  return chain
}

let openGeneration = 0

export async function openTaskInApp(deps: OpenTaskDeps, taskId: number): Promise<void> {
  if (!Number.isInteger(taskId) || taskId <= 0) return
  const generation = ++openGeneration
  const alive = () => generation === openGeneration && (deps.isActive ? deps.isActive() : true)

  const result = await deps.fetchTask(taskId)
  if (!alive()) return
  if (!result.success) {
    deps.notify(t('task.openCard.failed', { error: result.error }))
    return
  }

  const task = result.data
  const [ancestors, inboxProjectId] = await Promise.all([
    ancestorsOf(deps.fetchTask, task).catch(() => []),
    deps.inboxProjectId().catch(() => 0),
  ])
  if (!alive()) return
  const route = routeForTask(task, inboxProjectId)
  useSelectionStore.getState().requestOpenTask(taskId, { ancestors, task, targetPathname: pathnameForRoute(route) })
  deps.navigate(route)
}

/**
 * The tasks a list keeps (`kept`, after its filters) plus the ones of `all` that were asked for,
 * in the order of `all`. A list keeps a requested task while the view is open, whatever its filters
 * say, so a link to a task never lands on a list that holds it back. `kept` itself (the same array)
 * when nothing asked for was left out.
 */
export function withRevealed<T extends { id: number }>(all: readonly T[], kept: readonly T[], revealed: ReadonlySet<number>): T[] {
  if (revealed.size === 0) return kept as T[]
  const keptIds = new Set(kept.map((task) => task.id))
  if (!all.some((task) => revealed.has(task.id) && !keptIds.has(task.id))) return kept as T[]
  return all.filter((task) => keptIds.has(task.id) || revealed.has(task.id))
}

/** The waiting a request gets before its task opens in a card of its own instead. */
export const OPEN_REQUEST_MIN_WAIT_MS = 600
/** No request of the app has been out for this long: the list has what it will show. */
export const OPEN_REQUEST_QUIET_MS = 500
/** However busy the app is, a request is not left waiting longer than this. */
export const OPEN_REQUEST_TTL_MS = 10_000

/**
 * Whether a request no row has taken should still wait (`elapsedMs` since it was made; `quietMs`
 * since the app last had a request out, 0 while one is out) or open its task in a card.
 */
export function openRequestDecision(elapsedMs: number, quietMs: number): 'wait' | 'card' {
  if (elapsedMs >= OPEN_REQUEST_TTL_MS) return 'card'
  if (elapsedMs >= OPEN_REQUEST_MIN_WAIT_MS && quietMs >= OPEN_REQUEST_QUIET_MS) return 'card'
  return 'wait'
}
