import type { Task } from './vikunja-types'
import type { GatheredList } from '@/stores/reorder-store'
import type { TaskStep } from './reorder-positions'
import { isUndatedTask } from './reorder-positions'
import { TASK_ORDER_LABEL_KEYS } from './task-order-labels'
import { canTradeInGathered, dropOrderOf, followsProjects, tieOnOwnKeys } from '../../shared/gathered-order'
import { haveSameDue, orderAllowsReorder } from '../../shared/task-order'
import { t } from '../../shared/i18n'

// Move up and Move down (Alt+Shift+arrows, the row menu) in a list that gathers tasks from projects
// (cross-app semantics 12.7): one place, where a drag could go too.

export type GatheredStepPlan =
  | { ok: true; displayed: Task[] }
  /** `message` is null when the list does not hold the task; `toast` for what is not simply the end of a list. */
  | { ok: false; message: string | null; toast: boolean }

const refused = (message: string, toast = true): GatheredStepPlan => ({ ok: false, message, toast })

export function planGatheredStep({ tasks, order }: GatheredList, taskId: number, step: TaskStep): GatheredStepPlan {
  const index = tasks.findIndex((entry) => entry.id === taskId)
  if (index === -1) return { ok: false, message: null, toast: false }
  const task = tasks[index]
  // Past a row that was just completed and stays a moment.
  const by = step === 'up' ? -1 : 1
  let to = index + by
  while (tasks[to]?.done) to += by
  const neighbour = tasks[to] as Task | undefined
  if (neighbour && canTradeInGathered(order, task, neighbour)) {
    const displayed = tasks.filter((entry) => entry.id !== taskId)
    displayed.splice(to, 0, task)
    return { ok: true, displayed }
  }

  const { title } = task
  if (task.done) return refused(t('taskActions.listKeepsOrder'))
  if (order.moved?.has(task.id) || (neighbour && order.moved?.has(neighbour.id))) {
    return refused(t('taskActions.blockersFirstKeepsOrder'))
  }
  if (!followsProjects(order)) return refused(t('taskActions.listKeepsOrder'))
  const projectOrder = dropOrderOf(order, task.project_id)
  if (!orderAllowsReorder(projectOrder)) {
    return refused(t('taskActions.projectSortedBy', {
      project: order.titleOf(task.project_id),
      order: t(TASK_ORDER_LABEL_KEYS[projectOrder]),
    }))
  }
  if (neighbour && neighbour.project_id === task.project_id) {
    if (!tieOnOwnKeys(order, task, neighbour)) {
      return refused(t(haveSameDue(task, neighbour) ? 'taskActions.listKeepsOrder' : 'taskActions.otherDueDateHere'))
    }
    // The project's own "Due date, then manual".
    if (isUndatedTask(task)) return refused(t('taskActions.alreadyFirstUndated', { title }), false)
    return refused(t('taskActions.otherDueDate'))
  }
  return refused(t(step === 'up' ? 'taskActions.alreadyFirst' : 'taskActions.alreadyLast', { title }), false)
}
