/**
 * The order of a list that gathers tasks from projects (docs/cross-app-semantics-v1.md section
 * 12.7): Today, Upcoming, Anytime, a label's list, Flagged and custom lists. The list's own sort
 * keys come first, then the project, then that project's own order. Two rows trade places when
 * nothing but the project's order tells them apart and it leaves the place to the user, so a drag
 * there is a drag in the project. Android has the same rules (`util/GatheredOrder.kt`); both run the
 * `taskOrder.gathered` vectors of `test-fixtures/cross-app-semantics-v1.json`.
 */
import { canTradePlaces, compareTasksByOrder, type OrderableTask, type TaskOrderKey } from './task-order'
import { customListComparator, type CustomListSortable, type CustomListSortKey } from './custom-list-sort'

export interface GatheredOrder {
  /** What the list sorts by itself, as the keys of a custom list; none: the projects decide everything. */
  sort: readonly CustomListSortKey[]
  /** The order a project uses (`resolveTaskOrder`). */
  orderOf: (projectId: number) => TaskOrderKey
  /** The title a project is listed by. */
  titleOf: (projectId: number) => string
  /** Rows Blockers first placed before their own turn (section 3.6): they cannot be dragged. */
  moved?: ReadonlySet<number>
}

export interface GatheredTask extends CustomListSortable {
  id: number
  project_id: number
}

/** Today (each of its sections) and Upcoming (each day). */
export const DUE_DATE_SORT: readonly CustomListSortKey[] = [{ sort_by: 'due_date', order_by: 'asc' }]
/** Anytime, a label's list, Flagged. */
export const NO_SORT: readonly CustomListSortKey[] = []

/** `position` as a key only means something within a project, so the keys after it are not used. */
function splitKeys(sort: readonly CustomListSortKey[]): { own: readonly CustomListSortKey[]; position: CustomListSortKey | null } {
  const at = sort.findIndex((key) => key.sort_by === 'position')
  return at === -1 ? { own: sort, position: null } : { own: sort.slice(0, at), position: sort[at] }
}

const isDescending = (key: CustomListSortKey | null): boolean => key?.order_by?.toLowerCase() === 'desc'

/** The order a drop in the project's own list is planned by (`planDropInProject`). */
export function dropOrderOf(order: GatheredOrder, projectId: number): TaskOrderKey {
  return splitKeys(order.sort).position ? 'manual' : order.orderOf(projectId)
}

/** Whether the list sorts some rows itself that its projects would leave to the user. */
export function tieOnOwnKeys(order: GatheredOrder, a: GatheredTask, b: GatheredTask): boolean {
  const own = customListComparator<GatheredTask>(splitKeys(order.sort).own)
  return !own || own(a, b) === 0
}

/** Whether the list leaves the rows of a project to its order at all; not when it is sorted by position, last first. */
export function followsProjects(order: GatheredOrder): boolean {
  return !isDescending(splitKeys(order.sort).position)
}

/**
 * A sorted copy. `positionOf` answers a task's position in its project's list view, which the task
 * itself does not state outside that view; one that is not known counts as 0.
 */
export function sortGathered<T extends GatheredTask>(
  tasks: readonly T[],
  order: GatheredOrder,
  positionOf: (task: T) => number | undefined = (task) => task.position,
): T[] {
  const { own: ownKeys, position } = splitKeys(order.sort)
  const own = customListComparator<GatheredTask>(ownKeys)
  const backwards = isDescending(position)
  const titles = new Map<number, string>()
  const orders = new Map<number, TaskOrderKey>()
  for (const { project_id: id } of tasks) {
    if (orders.has(id)) continue
    titles.set(id, order.titleOf(id).toLowerCase())
    orders.set(id, dropOrderOf(order, id))
  }
  const rows = tasks.map((task) => ({ task, placed: placedTask(task, positionOf(task)) }))
  rows.sort((a, b) => {
    const byOwn = own ? own(a.task, b.task) : 0
    if (byOwn !== 0) return byOwn
    const left = a.task.project_id
    const right = b.task.project_id
    if (left !== right) {
      const [x, y] = [titles.get(left)!, titles.get(right)!]
      return x < y ? -1 : x > y ? 1 : left - right
    }
    const inProject = compareTasksByOrder(orders.get(left), a.placed, b.placed)
    return backwards ? -inProject : inProject
  })
  return rows.map((row) => row.task)
}

/** The fields the project's order reads, with the position from the project's list view. */
function placedTask(task: GatheredTask, position: number | undefined): OrderableTask {
  const { id, title, due_date, priority, created } = task
  return { id, title, due_date, priority, created, position }
}

/** Whether two rows can trade places by hand. A done task has no place in its project's list. */
export function canTradeInGathered(order: GatheredOrder, a: GatheredTask, b: GatheredTask): boolean {
  return followsProjects(order)
    && !order.moved?.has(a.id)
    && !order.moved?.has(b.id)
    && a.project_id === b.project_id
    && !a.done
    && !b.done
    && tieOnOwnKeys(order, a, b)
    && canTradePlaces(dropOrderOf(order, a.project_id), a, b)
}

/**
 * The projects that have rows only their position tells apart: the ones whose positions have to be
 * known. The rows can come in any order.
 */
export function projectsByPosition(tasks: readonly GatheredTask[], order: GatheredOrder): Set<number> {
  const ids = new Set<number>()
  const open = sortGathered(tasks.filter((task) => !task.done), order, () => 0)
  for (let i = 1; i < open.length; i++) {
    const [a, b] = [open[i - 1], open[i]]
    if (a.project_id !== b.project_id || ids.has(b.project_id) || !tieOnOwnKeys(order, a, b)) continue
    const byOrder = compareTasksByOrder(dropOrderOf(order, b.project_id), { ...placedTask(a, 0), id: 0 }, { ...placedTask(b, 0), id: 0 })
    if (byOrder === 0) ids.add(b.project_id)
  }
  return ids
}
