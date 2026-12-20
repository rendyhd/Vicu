// Where a dragged task gets its position. Vikunja orders a list view by a float `position` per
// task. In the default order ("Due date, then manual") the list shows dated tasks first (by date)
// and then the undated ones (see task-sort.ts); the position only orders the tasks with the same due
// date, and the undated ones, among themselves, so only those anchor a drop. In the manual order
// every row is in position order and every row anchors (`anchorsFor`, cross-app semantics 12.4).
//
// A drop normally sends one position, the middle between those neighbours. That fails when
// the neighbours share a position, which is common: every task moved into a project gets position
// 0 in its list view, and repeated drops in the same gap converge. The middle of two equal numbers
// is the same number, so the task stayed where it was and the drag looked like it did nothing
// (the Inbox reorder bug). When there is no room, the rows that anchor are spread out again in
// their new order.

import { NULL_DATE } from './constants'
import type { Task } from './vikunja-types'
import { canTradePlaces, haveSameDue, orderAllowsReorder, parseTaskOrder } from '../../shared/task-order'
import { t } from '../../shared/i18n'
import { TASK_ORDER_LABEL_KEYS } from './task-order-labels'

/** The distance Vikunja keeps between neighbouring positions. */
export const POSITION_STEP = 2 ** 16
/** Neighbours closer than this have no room for another task between them. */
export const MIN_POSITION_GAP = 1

export interface PositionUpdate {
  taskId: number
  position: number
}

export function isUndatedTask(task: Pick<Task, 'due_date'>): boolean {
  return !task.due_date || task.due_date === NULL_DATE
}

/** Which rows give a drop its position. */
export type PositionAnchor = (task: Pick<Task, 'due_date'>) => boolean

/** The rows that anchor `moved`: every row in the manual order, the ones with its due date otherwise. */
export function anchorsFor(order: unknown, moved: Pick<Task, 'due_date'>): PositionAnchor {
  return order === 'manual' ? () => true : (task) => haveSameDue(task, moved)
}

/**
 * The position for a task dropped at `targetIdx` of `tasks` (the list without the dragged task):
 * the middle between the nearest anchors above and below (by default the undated tasks), half a step past the last one at
 * the end, half of the first at the top. `hasRoom` is false when the neighbours are equal or too
 * close for the middle to tell them apart.
 */
export function insertPosition(
  tasks: readonly Task[],
  targetIdx: number,
  anchors: PositionAnchor = isUndatedTask,
): { position: number; hasRoom: boolean } {
  let above = 0
  for (let i = Math.min(targetIdx - 1, tasks.length - 1); i >= 0; i--) {
    const candidate = tasks[i]
    if (candidate && anchors(candidate)) {
      above = candidate.position ?? 0
      break
    }
  }

  let below = above + POSITION_STEP
  for (let i = targetIdx; i < tasks.length; i++) {
    const candidate = tasks[i]
    if (candidate && anchors(candidate)) {
      below = candidate.position ?? 0 // A missing position counts as 0 (12.2).
      break
    }
  }

  return { position: (above + below) / 2, hasRoom: below - above >= MIN_POSITION_GAP }
}

export interface MovePlan {
  /** The new position of the dragged task. */
  position: number
  /** Other tasks that have to move too, when there was no room; empty otherwise. */
  renumbered: PositionUpdate[]
}

/**
 * What to send when a task is inserted at `index` among `others` (unnesting or cross-section drop).
 * With room, only the inserted task gets a position. Without room, every anchor is renumbered one
 * step apart around the inserted slot.
 */
export function planInsert(
  others: readonly Task[],
  index: number,
  anchors: PositionAnchor,
): MovePlan {
  const insert = insertPosition(others, index, anchors)
  if (insert.hasRoom) return { position: insert.position, renumbered: [] }

  const renumbered: PositionUpdate[] = []
  let insertedPosition = insert.position
  let next = POSITION_STEP
  const clamped = Math.max(0, Math.min(index, others.length))
  for (let i = 0; i <= others.length; i++) {
    if (i === clamped) {
      insertedPosition = next
      next += POSITION_STEP
    }
    const entry = others[i]
    if (!entry || !anchors(entry)) continue
    const position = next
    next += POSITION_STEP
    if (entry.position !== position) renumbered.push({ taskId: entry.id, position })
  }
  return { position: insertedPosition, renumbered }
}

/**
 * What to send when the task at `oldIndex` is dropped at `newIndex` (the index in the list
 * without it, like dnd-kit's `arrayMove`). With room, only the dragged task changes. Without,
 * every anchor (by default the tasks with its due date) gets a fresh position in the new order, one
 * step apart, and only the ones whose position actually changes are listed.
 */
export function planMove(
  tasks: readonly Task[],
  oldIndex: number,
  newIndex: number,
  anchors: PositionAnchor = anchorsFor('due_date_first', tasks[oldIndex]),
): MovePlan {
  const moved = tasks[oldIndex]
  const without = tasks.filter((_, index) => index !== oldIndex)
  const insert = insertPosition(without, newIndex, anchors)
  if (insert.hasRoom) return { position: insert.position, renumbered: [] }

  const ordered = [...without.slice(0, newIndex), moved, ...without.slice(newIndex)]
  const renumbered: PositionUpdate[] = []
  let movedPosition = insert.position
  let next = POSITION_STEP
  for (const entry of ordered) {
    if (entry !== moved && !anchors(entry)) continue
    const position = next
    next += POSITION_STEP
    if (entry === moved) movedPosition = position
    else if (entry.position !== position) renumbered.push({ taskId: entry.id, position })
  }
  return { position: movedPosition, renumbered }
}

/** A task of a project's own list (its list view): what a place there is planned from. */
export interface ListedTask {
  id: number
  position: number
  due_date?: string | null
}

/**
 * Where a task belongs in its project's own list after a drag in a list that may show only some of
 * the project's tasks (cross-app semantics 12.7, "The drop"). `listed` is every open task of the
 * project, `displayed` the rows on screen the task can trade places with, the task already in its new
 * place (no other rows: a task of another day says nothing about where this one goes), and `order`
 * which tasks of the project it can trade places with.
 *
 * It passes no more tasks than it has to: directly before the row now below it when it comes from
 * further down, directly after the row now above it when it comes from further up. When it already
 * lies between the two it keeps its position. Null when the project's list does not hold the task or
 * the order does not let it be dragged.
 */
export function planDropInProject(
  listed: readonly ListedTask[],
  displayed: readonly Dated[],
  taskId: number,
  order: unknown,
): MovePlan | null {
  const moved = displayed.find((entry) => entry.id === taskId)
  if (!moved) return null
  const rows = listed
    .filter((entry) => canTradePlaces(order, moved, entry))
    .sort((a, b) => a.position - b.position || a.id - b.id)
  const from = rows.findIndex((entry) => entry.id === taskId)
  if (from === -1) return null
  const others = rows.filter((entry) => entry.id !== taskId)
  const placeOf = new Map(others.map((entry, index) => [entry.id, index]))
  // Only rows the project's list has count: one completed meanwhile says nothing about a place.
  const shown = displayed.filter((entry) => entry.id === taskId || placeOf.has(entry.id))
  const at = shown.findIndex((entry) => entry.id === taskId)
  const above = shown[at - 1] && placeOf.get(shown[at - 1].id)
  const below = shown[at + 1] && placeOf.get(shown[at + 1].id)
  let target: number
  if (above !== undefined && from <= above) target = above + 1
  else if (below !== undefined && from > below) target = below
  else return { position: rows[from].position, renumbered: [] }

  const before = others[target - 1]?.position ?? 0
  const after = others[target]?.position
  if (after === undefined) return { position: before + POSITION_STEP, renumbered: [] }
  if (after - before >= MIN_POSITION_GAP) return { position: (before + after) / 2, renumbered: [] }

  const renumbered: PositionUpdate[] = []
  others.forEach((entry, index) => {
    const position = (index < target ? index + 1 : index + 2) * POSITION_STEP
    if (entry.position !== position) renumbered.push({ taskId: entry.id, position })
  })
  return { position: (target + 1) * POSITION_STEP, renumbered }
}

type Dated = Pick<ListedTask, 'id' | 'due_date'>

export type TaskStep = 'up' | 'down'

/**
 * Why a row cannot take a step: it is not in the list, the order sorts every row (Priority, Title
 * ...), the row next to it has another due date in "Due date, then manual", or there is no row to
 * pass (the edge of the list, or a dated row above the first undated one).
 */
export type TaskStepBlock = 'not-listed' | 'sorted' | 'dated' | 'edge'

export type TaskStepPlan =
  | { ok: true; neighbour: Task; plan: MovePlan }
  | { ok: false; reason: TaskStepBlock }

/**
 * Move up and Move down (Alt+Shift+arrows, the row menu): the task at its place in `tasks` (the
 * list as displayed) trades places with the row above or below. Like a drag (cross-app semantics
 * 12.4) the order must let the two trade places, so in "Due date, then manual" a row never passes
 * one with another due date. The positions come from planMove, so equal neighbours are spread.
 */
export function planTaskStep(tasks: readonly Task[], taskId: number, step: TaskStep, order: unknown): TaskStepPlan {
  const index = tasks.findIndex((entry) => entry.id === taskId)
  if (index === -1) return { ok: false, reason: 'not-listed' }
  if (!orderAllowsReorder(order)) return { ok: false, reason: 'sorted' }
  const moved = tasks[index]
  // In the list without the moved task the row below sits at `index`, so going after it is `index + 1`.
  const newIndex = step === 'up' ? index - 1 : index + 1
  const neighbour = tasks[newIndex]
  if (!neighbour) return { ok: false, reason: 'edge' }
  if (!canTradePlaces(order, moved, neighbour)) return { ok: false, reason: isUndatedTask(moved) ? 'edge' : 'dated' }
  return { ok: true, neighbour, plan: planMove(tasks, index, newIndex, anchorsFor(order, moved)) }
}

/** What is said when a step cannot be taken. */
export function taskStepRefusal(
  result: Extract<TaskStepPlan, { ok: false }>,
  title: string,
  step: TaskStep,
  order: unknown,
  /** The edge is a dated row (the first undated row in "Due date, then manual"), not the list's end. */
  datedEdge: boolean,
): { message: string; toast: boolean } | null {
  switch (result.reason) {
    case 'not-listed':
      return null
    case 'sorted':
      return {
        message: t('taskActions.sortedBy', { order: t(TASK_ORDER_LABEL_KEYS[parseTaskOrder(order)]) }),
        toast: true,
      }
    case 'dated':
      return { message: t('taskActions.otherDueDate'), toast: true }
    case 'edge':
      return {
        message: datedEdge
          ? t('taskActions.alreadyFirstUndated', { title })
          : t(step === 'up' ? 'taskActions.alreadyFirst' : 'taskActions.alreadyLast', { title }),
        toast: false,
      }
  }
}

/** The tasks with the given positions applied (a copy; tasks that are not listed are returned as they are). */
export function applyPositionUpdates<T extends { id: number; position: number }>(
  tasks: readonly T[],
  updates: readonly PositionUpdate[],
): T[] {
  const positions = new Map(updates.map((update) => [update.taskId, update.position]))
  return tasks.map((entry) => (positions.has(entry.id) ? { ...entry, position: positions.get(entry.id)! } : entry))
}

/**
 * Sends the positions of a move one request after the other (the server does not take parallel
 * writes to one view well), the other items first and the dragged one last, and stops at the first
 * failure by letting `send` throw. A refetch afterwards shows what the server really holds.
 */
export async function sendPositionUpdates<U>(
  send: (update: U) => Promise<void>,
  moved: U,
  renumbered: readonly U[] = [],
): Promise<void> {
  for (const update of renumbered) await send(update)
  await send(moved)
}

export interface SiblingPositionUpdate {
  id: number
  position: number
}

export interface SiblingMovePlan {
  /** The new position of the dragged item. */
  position: number
  /** Other siblings that have to move too, when there was no room; empty otherwise. */
  renumbered: SiblingPositionUpdate[]
}

/**
 * The project counterpart of planMove, for sidebar projects and sections: siblings in display
 * order, the one at `oldIndex` dropped at `newIndex` (the index in the list without it). Equal or
 * very close neighbours happen (position 0 from imports and API clients, repeated drops into one
 * gap converging) and the middle between them is the same number, so the drag changed nothing.
 * With room only the dragged project changes; without, every sibling gets a fresh position one
 * step apart in the new order and only those whose position changes are listed.
 */
export function planSiblingMove(
  siblings: readonly { id: number; position: number }[],
  oldIndex: number,
  newIndex: number,
): SiblingMovePlan {
  const moved = siblings[oldIndex]
  const without = siblings.filter((_, index) => index !== oldIndex)
  const above = without[newIndex - 1]?.position ?? 0
  const below = without[newIndex]?.position ?? above + POSITION_STEP
  if (below - above >= MIN_POSITION_GAP) return { position: (above + below) / 2, renumbered: [] }

  const ordered = [...without.slice(0, newIndex), moved, ...without.slice(newIndex)]
  const renumbered: SiblingPositionUpdate[] = []
  let movedPosition = (above + below) / 2
  ordered.forEach((entry, index) => {
    const position = (index + 1) * POSITION_STEP
    if (entry === moved) movedPosition = position
    else if (entry.position !== position) renumbered.push({ id: entry.id, position })
  })
  return { position: movedPosition, renumbered }
}

/**
 * A section made between two others: it is created last, so when it belongs earlier this plans the
 * move from the end to `index` (null when it already is in place, or for an index at the end).
 */
export function planInsertedSibling(
  siblings: readonly { id: number; position: number }[],
  created: { id: number; position: number },
  index: number,
): SiblingMovePlan | null {
  if (index >= siblings.length) return null
  return planSiblingMove([...siblings, created], siblings.length, index)
}
