/**
 * Where a row's date phrases sit (design-system section 4; issues rendyhd/Vicu#98 and
 * rendyhd/Vicu-Mobile#137). What a phrase says decides: a day or a time on its own stays in the
 * trailing cluster, beside the title; a day with a time and a time block go to the start of the meta
 * line. The title and the widths play no part, so a date of one form is always in the same place.
 * The vectors are `rowDates` in test-fixtures/design-tokens-v1.json. The phone has the same rule
 * (`RowDates.kt` in vicu-android).
 */
import { type DateContext } from './date-display'
import { diffLocalDays, isDateOnly, isNoDueDate, toLocalDate } from './due-dates'

/** What a date phrase says: only a day, only a time of day, both, or a block's start and end. */
export type RowDateForm = 'day' | 'time' | 'dayAndTime' | 'block'

/** Whether phrases of these forms sit at the start of the meta line instead of beside the title. */
export function datesGoBelow(forms: readonly RowDateForm[]): boolean {
  return forms.some((form) => form === 'dayAndTime' || form === 'block')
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

/** Whether a task that shows only its due date shows it under the title (the rows of the reviews). */
export function dueGoesBelow(dueDate: string | null | undefined, now: Date = new Date()): boolean {
  const form = dueDateForm(dueDate, 'row', now)
  return form !== null && datesGoBelow([form])
}
