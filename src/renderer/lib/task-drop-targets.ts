import { pointerWithin, rectIntersection, type Collision, type CollisionDetection } from '@dnd-kit/core'
import type { Task } from './vikunja-types'
import { canTradePlaces } from '../../shared/task-order'
import { canTradeInGathered } from '../../shared/gathered-order'
import { rowBandAtPointer } from './drag-overlay'
import { gatheredListOf, reorderContextOf, useReorderStore } from '@/stores/reorder-store'

// Where in a list a dragged task would go. The sidebar and the Plan screen come first (AppShell).

type TargetData = { type?: string; sortable?: boolean; task?: Task }

function targetOf(collision: Collision): TargetData | undefined {
  return collision.data?.droppableContainer?.data?.current as TargetData | undefined
}

/**
 * Whether a row takes the dragged task beside it. In the task's own list only where the order lets
 * the two trade places (cross-app semantics 12.4), so the rows do not part for a drop that would be
 * refused; a task of another list comes into this one, at any row. A row of a list that gathers tasks
 * from projects (section 12.7) only takes a task of its own group: a drop there moves the task within
 * its project and never changes its day or project.
 */
export function rowTakesTask(dragged: Task, row: Task): boolean {
  if (dragged.id === row.id) return true
  const state = useReorderStore.getState()
  const gathered = gatheredListOf(state, row.id)
  if (gathered || gatheredListOf(state, dragged.id)) {
    return !!gathered && gathered === gatheredListOf(state, dragged.id) && canTradeInGathered(gathered.order, dragged, row)
  }
  const list = reorderContextOf(state, dragged.id)
  if (!list || !list.tasks.some((task) => task.id === row.id)) return true
  return canTradePlaces(list.order, dragged, row)
}

/**
 * The targets of a task dragged over a list: the middle of a row under the pointer makes it a
 * subtask (section 24.6), else the row, section header or section end under the pointer, else what
 * the row's own column holds at the pointer's height. Making a subtask takes the pointer on that
 * middle: it never comes from the last step, or a drop between two rows that cannot take the task
 * would put it under one of them.
 */
export function taskListCollisions(args: Parameters<CollisionDetection>[0], fromParent: boolean): Collision[] {
  const dragged = (args.active.data.current as TargetData | undefined)?.task
  const takes = (collision: Collision) => {
    const target = targetOf(collision)
    if (target?.type === 'plan-drop' || target?.type === 'task-nest') return false
    return !(target?.type === 'task' && target.task && dragged) || rowTakesTask(dragged, target.task)
  }

  const atPointer = pointerWithin(args)
  const nest = atPointer.find((collision) => targetOf(collision)?.type === 'task-nest')
  if (nest) return [nest]

  // By the pointer: the overlay is drawn beside it, so its box says nothing about where the task is going.
  const underPointer = atPointer.filter(takes)
  if (underPointer.length > 0) return underPointer

  // A nested row leaves its parent only where the pointer is over a place in the list: dropped
  // among its sibling rows or beside the list, it stays where it is.
  if (fromParent) return []

  // Over no target (beside the list): the row's own column at the pointer's height.
  const row = args.active.rect.current.initial
  const collisionRect = row && args.pointerCoordinates ? rowBandAtPointer(row, args.pointerCoordinates) : args.collisionRect
  return rectIntersection({ ...args, collisionRect }).filter(takes)
}
