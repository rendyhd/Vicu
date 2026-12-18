/**
 * Duplicate (docs/cross-app-semantics-v1.md section 15): a new open task in the same project with
 * the original's fields, labels, assignees (on a shared project) and subtasks, nested ones
 * included, through the create quick add uses: queued with its labels when the server cannot be
 * reached. A subtask relation needs both tasks on the server, so a copy that only exists offline
 * goes without its subtasks and says so. The writes are injected so this stays testable.
 */
import { isNullDate } from './date-utils'
import { isTempTaskId } from './pending-cache'
import { t } from '../../shared/i18n'
import type { RepeatPattern } from '../../shared/repeat-pattern'
import type { CreateTaskPayload, Label, PersonRef, Task } from './vikunja-types'

export interface DuplicateDeps {
  createTask(projectId: number, payload: CreateTaskPayload, labels: Label[], pattern: RepeatPattern | null): Promise<Task>
  /** The set days a task repeats on (section 27), or null. */
  patternOf(task: Task): RepeatPattern | null
  addLabel(task: Task, label: Label): Promise<void>
  assign(task: Task, person: PersonRef): Promise<void>
  createSubtaskRelation(parentId: number, childId: number): Promise<void>
  /** The subtasks of a task, in order, as full tasks. */
  subtasksOf(task: Task): Promise<Task[]>
  isShared(projectId: number): boolean
}

export interface DuplicateResult {
  copy: Task
  problems: string[]
  /** Every task made: the copy first, then its copied subtasks. Undo deletes them in reverse. */
  made: Task[]
}

/** What a copy takes from `task` (section 15): always open, no comments, attachments or position. */
export function duplicatePayload(task: Task): CreateTaskPayload {
  const payload: CreateTaskPayload = { title: task.title }
  if (task.description) payload.description = task.description
  if (!isNullDate(task.due_date)) payload.due_date = task.due_date
  if (!isNullDate(task.start_date)) payload.start_date = task.start_date
  if (!isNullDate(task.end_date)) payload.end_date = task.end_date
  if (task.priority) payload.priority = task.priority
  if (task.repeat_after) payload.repeat_after = task.repeat_after
  if (task.repeat_mode) payload.repeat_mode = task.repeat_mode
  if (task.reminders?.length) payload.reminders = task.reminders.map((r) => ({ ...r }))
  return payload
}

export async function duplicateTask(task: Task, deps: DuplicateDeps): Promise<DuplicateResult> {
  const problems: string[] = []
  const made: Task[] = []
  const shared = deps.isShared(task.project_id)
  const visited = new Set<number>([task.id])

  const copyOf = async (original: Task): Promise<Task> => {
    const labels = original.labels ?? []
    const copy = await deps.createTask(original.project_id, duplicatePayload(original), labels, deps.patternOf(original))
    made.push(copy)
    // A queued create carries its labels; a created one gets them now.
    if (!isTempTaskId(copy.id)) {
      for (const label of labels) {
        try {
          await deps.addLabel(copy, label)
        } catch {
          problems.push(t('taskActions.duplicateLabelFailed', { title: copy.title }))
        }
      }
    }
    if (shared) {
      for (const person of original.assignees ?? []) {
        try {
          await deps.assign(copy, person)
        } catch {
          problems.push(t('taskActions.duplicateAssignFailed', { name: person.name || person.username, title: copy.title }))
        }
      }
    }
    const children = (await deps.subtasksOf(original)).filter((child) => !visited.has(child.id))
    if (children.length === 0) return copy
    if (isTempTaskId(copy.id)) {
      problems.push(t('taskActions.duplicateOfflineSubtasks', { title: copy.title }))
      return copy
    }
    for (const child of children) {
      visited.add(child.id)
      try {
        const childCopy = await copyOf(child)
        if (isTempTaskId(childCopy.id)) {
          problems.push(t('taskActions.duplicateSubtaskOffline', { title: copy.title }))
        } else {
          await deps.createSubtaskRelation(copy.id, childCopy.id)
        }
      } catch {
        problems.push(t('taskActions.duplicateSubtaskFailed', { title: copy.title }))
      }
    }
    return copy
  }

  const copy = await copyOf(task)
  return { copy, problems, made }
}

/**
 * What the toast after Duplicate says (vicu-android issue 97): the copy by name when there is one,
 * otherwise how many, or the first problem.
 */
export function duplicateMessage(results: readonly DuplicateResult[], problems: readonly string[]): string {
  if (problems.length > 0) return problems.length === 1 ? problems[0] : t('taskActions.duplicateAndMore', { problem: problems[0], count: problems.length - 1 })
  return results.length === 1 ? t('taskActions.duplicatedOne', { title: results[0].copy.title }) : t('taskActions.duplicatedMany', { count: results.length })
}

/**
 * The tasks a selection duplicates: each once, and a selected subtask of another selected task
 * only with that task (section 15). `descendantIds` gives every task below one.
 */
export function duplicationRoots(selected: readonly Task[], descendantIds: (task: Task) => number[]): Task[] {
  const inside = new Set(selected.flatMap(descendantIds))
  return selected.filter((task) => !inside.has(task.id))
}
