/**
 * Where a row's trailing cluster stands (design-system section 4; issues rendyhd/Vicu#98 and
 * rendyhd/Vicu-Mobile#137): the avatars, icons, reminder bell and date phrases, always right aligned.
 * On the title's last line when they fit there, else on the line under the title. The vectors are
 * `rowDates` in test-fixtures/design-tokens-v1.json. The phone has the same rule (`RowDates.kt` in
 * vicu-android).
 */
import { type DateContext } from './date-display'
import { diffLocalDays, isDateOnly, isNoDueDate, toLocalDate } from './due-dates'

/** What a date phrase says: only a day, only a time of day, both, or a block's start and end. */
export type RowDateForm = 'day' | 'time' | 'dayAndTime' | 'block'

/** `title`: the right end of the title's last line. `next`: the right end of the line under the title. */
export type ClusterPlace = 'title' | 'next'

/** The least space between the title's last line and the cluster (`rowDates.gap`). */
export const CLUSTER_GAP = 6

/** Whether phrases of these forms say no more than a day or a time, which a title of one line is cut off for. */
export function isShortCluster(forms: readonly RowDateForm[]): boolean {
  return !forms.some((form) => form === 'dayAndTime' || form === 'block')
}

export interface ClusterFit {
  /** The title lines the row density allows. */
  maxLines: number
  /** The lines the title takes at the full width `line`, without that limit. */
  lines: number
  /** The width of its last line. */
  last: number
  line: number
  /** The width of the cluster, 0 for none. */
  cluster: number
  short: boolean
}

/** Where a row's trailing cluster stands. */
export function clusterPlace({ maxLines, lines, last, line, cluster, short }: ClusterFit): ClusterPlace {
  if (cluster <= 0) return 'title'
  if (lines <= maxLines && last + CLUSTER_GAP + cluster <= line) return 'title'
  // A row of one title line stays one line: the title is cut off before a day or a time.
  return maxLines === 1 && short ? 'title' : 'next'
}

/**
 * The form of the phrase `formatDateDisplay` makes for a context (`rowDates.forms`). `days` is the
 * day counted from today. Null when the context says nothing about such a date.
 */
export function rowDateForm(context: DateContext, days: number, hasTime: boolean): RowDateForm | null {
  switch (context) {
    case 'row':
    case 'chip':
      return hasTime ? 'dayAndTime' : 'day'
    case 'row.inToday':
      if (days !== 0) return hasTime ? 'dayAndTime' : 'day'
      return hasTime ? 'time' : null
    case 'row.inDayGroup':
      return hasTime ? 'time' : null
    case 'logbook.time':
      return 'time'
    default:
      return 'day'
  }
}

/** The form of a task's due phrase; null without a due date, or when the context says nothing. */
export function dueDateForm(dueDate: string | null | undefined, context: DateContext = 'row', now: Date = new Date()): RowDateForm | null {
  if (isNoDueDate(dueDate)) return null
  const due = new Date(dueDate as string)
  if (Number.isNaN(due.getTime())) return null
  return rowDateForm(context, diffLocalDays(toLocalDate(now), toLocalDate(due)), !isDateOnly(dueDate as string))
}

/** Whether a task's due phrase says no more than a day or a time (the rows of the reviews). */
export function dueIsShort(dueDate: string | null | undefined, now: Date = new Date()): boolean {
  const form = dueDateForm(dueDate, 'row', now)
  return form === null || isShortCluster([form])
}
