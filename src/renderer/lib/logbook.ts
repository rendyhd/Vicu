import { isNullDate } from './date-utils'
import { formatDateDisplay, type DateFormat } from './date-display'
import { hasVicuMetadataMarker } from './metadata-tasks'
import { withoutNestedSubtasks } from './nested-subtasks'
import type { Task, TaskQueryParams } from './vikunja-types'

/**
 * The Logbook loads the completed tasks a page at a time, newest first, instead of the whole history
 * on every mount and invalidation (D-PERF-2, X-10). One page is a few screens of rows, so the first
 * paint costs one small request.
 */
export const LOGBOOK_PAGE_SIZE = 50

/**
 * The query of one Logbook page. Nested subtasks are kept in the page: hiding them needs the
 * parent, which may be on another page, so `logbookTasks` does it over the pages loaded so far.
 */
export function logbookPageParams(base: TaskQueryParams, page: number): TaskQueryParams {
  return { ...base, page, per_page: LOGBOOK_PAGE_SIZE, keep_nested_subtasks: true }
}

/** The loaded pages in order, without repeats: a task completed meanwhile shifts rows between pages. */
export function mergeLogbookPages(pages: ReadonlyArray<readonly Task[] | undefined>): Task[] {
  const seen = new Set<number>()
  const merged: Task[] = []
  for (const page of pages) {
    for (const task of page ?? []) {
      if (seen.has(task.id)) continue
      seen.add(task.id)
      merged.push(task)
    }
  }
  return merged
}

/**
 * Whether another page can be asked for: the last page requested has arrived and is full. Decided
 * on the raw page, before anything is hidden, or a page of mostly hidden rows would end the list.
 */
export function logbookHasMore(pages: ReadonlyArray<readonly Task[] | undefined>): boolean {
  const last = pages[pages.length - 1]
  return last !== undefined && last.length >= LOGBOOK_PAGE_SIZE
}

/**
 * What the Logbook shows of the pages loaded so far: implementation-detail tasks and nested
 * subtasks hidden (a completed subtask of a completed parent lives inside the parent, as before
 * paging).
 */
export function logbookTasks(pages: ReadonlyArray<readonly Task[] | undefined>): Task[] {
  const visible = mergeLogbookPages(pages).filter((task) => !hasVicuMetadataMarker(task.description))
  return withoutNestedSubtasks(visible)
}

/** One day group of the Logbook: its heading and the rows under it, each with its completion time. */
export interface LogbookGroup {
  /** "Today", "Yesterday", "Mon 5 Oct" or "September 2026"; '' for tasks without a completion time. */
  title: string
  rows: { task: Task; time: string }[]
}

/**
 * The rows split into day groups by completion time (`logbook.group`), each row with its time of
 * day (`logbook.time`). The list is newest first, so a group is a run of neighbours with the same
 * heading. A task without a completion time (one reopened in the Logbook) has no time and stays in
 * the group it sits in; at the very top it forms a group without a heading.
 */
export function groupLogbookTasks(tasks: readonly Task[], now: Date, fmt: DateFormat): LogbookGroup[] {
  const groups: LogbookGroup[] = []
  for (const task of tasks) {
    const completed = isNullDate(task.done_at) ? null : new Date(task.done_at)
    const title = completed ? formatDateDisplay('logbook.group', completed, now, false, fmt) : ''
    const time = completed ? formatDateDisplay('logbook.time', completed, now, false, fmt) : ''
    const last = groups[groups.length - 1]
    if (last && (last.title === title || !completed)) last.rows.push({ task, time })
    else groups.push({ title, rows: [{ task, time }] })
  }
  return groups
}

/**
 * How many pages the Logbook loads, at most, while it looks for a task a link asked for (Quick
 * find, a reminder): past that it shows the task where it belongs without the pages in between.
 */
export const LOGBOOK_SEARCH_MAX_PAGES = 20

function doneTime(task: Pick<Task, 'done_at'>): number | null {
  if (isNullDate(task.done_at)) return null
  const time = new Date(task.done_at).getTime()
  return Number.isNaN(time) ? null : time
}

/**
 * Whether a requested task that the loaded rows do not hold may be on a later page: it was
 * completed before the oldest completion loaded so far. A task completed within what is loaded,
 * or without a completion time, is not on a later page (a filter left it out).
 */
export function requestedIsOlder(requested: Pick<Task, 'done_at'>, loaded: readonly Pick<Task, 'done_at'>[]): boolean {
  const time = doneTime(requested)
  if (time === null) return false
  let oldest: number | null = null
  for (const task of loaded) {
    const at = doneTime(task)
    if (at !== null && (oldest === null || at < oldest)) oldest = at
  }
  return oldest === null || time < oldest
}

/**
 * The rows with a requested task the Logbook does not list (an older page, Work and Personal, a
 * subtask, an archived project): placed by its completion, newest first, so it lands in its day.
 * The rows themselves when it is already there.
 */
export function withRequestedTask(tasks: readonly Task[], requested: Task): Task[] {
  if (tasks.some((task) => task.id === requested.id)) return tasks as Task[]
  const time = doneTime(requested)
  const at = time === null ? 0 : tasks.findIndex((task) => {
    const other = doneTime(task)
    return other !== null && other < time
  })
  const index = at < 0 ? tasks.length : at
  return [...tasks.slice(0, index), requested, ...tasks.slice(index)]
}
