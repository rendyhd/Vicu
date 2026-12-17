import { createContext, useContext } from 'react'
import { cn } from '@/lib/cn'
import { isNullDate, formatDueDate } from '@/lib/date-utils'
import { isDueToday, isOverdue } from '@/lib/due-dates'
import { useDateFormat } from '@/hooks/use-date-format'
import { formatBlockRow, formatDateDisplay } from '@/lib/date-display'
import type { TimeBlock } from '../../../shared/time-blocks'

type DueDateContext = 'row' | 'row.inToday' | 'row.inDayGroup' | 'chip'

/**
 * The day a task was completed, as the Logbook groups it (`logbook.group`, contract section 8.3):
 * "Today", "Yesterday", "Mon 5 Oct", "September 2026". A project's Completed list (section 12.6).
 */
export function TaskDoneDay({ doneAt, className, format = 'logbook.group' }: { doneAt: string; className?: string; format?: 'logbook.group' | 'logbook.time' }) {
  const fmt = useDateFormat()
  if (isNullDate(doneAt)) return null
  const completed = new Date(doneAt)
  if (Number.isNaN(completed.getTime())) return null
  return (
    <span className={cn('shrink-0 rounded-control px-1.5 py-0.5 text-meta tabular-nums text-text-secondary', className)}>
      {formatDateDisplay(format, completed, new Date(), false, fmt)}
    </span>
  )
}

/**
 * A task's time block on a row (`row.block`, contract section 8.3): "15:00–15:30", "Fri, 15:00–15:30".
 * `overdue` gives it the overdue style when it stands in for an overdue due date on its day (16.4).
 */
export function TaskBlockBadge({ block, overdue = false, className }: { block: TimeBlock; overdue?: boolean; className?: string }) {
  const fmt = useDateFormat()
  return (
    <span
      className={cn(
        'shrink-0 rounded-control px-1.5 py-0.5 text-meta font-medium',
        overdue ? 'bg-status-overdue/8 text-status-overdue' : 'text-accent-blue',
        className
      )}
    >
      {formatBlockRow(block.start, block.end, new Date(), fmt)}
    </span>
  )
}

/**
 * Where the rows are shown decides how much of the date they repeat (contract section 8.3): Today
 * already says "today", a day group of Upcoming already says the day. Rows default to `row`; the
 * open card's date is a `chip`.
 */
const DueDateContextValue = createContext<DueDateContext>('row')
export const DueDateContextProvider = DueDateContextValue.Provider

/** How the rows here phrase a due date. */
export function useDueDateContext(): DueDateContext {
  return useContext(DueDateContextValue)
}

interface TaskDueBadgeProps {
  dueDate: string
  className?: string
}

export function TaskDueBadge({ dueDate, className }: TaskDueBadgeProps) {
  const context = useDueDateContext()
  const fmt = useDateFormat()
  if (isNullDate(dueDate)) return null

  // Date, plus the time of day when the due date has an explicit time.
  const label = formatDueDate(dueDate, new Date(), fmt, context)
  if (!label) return null
  const overdue = isOverdue(dueDate)
  const today = isDueToday(dueDate)

  return (
    <span
      className={cn(
        'shrink-0 rounded-control px-1.5 py-0.5 text-meta font-medium',
        overdue && 'bg-status-overdue/8 text-status-overdue',
        today && !overdue && 'text-status-today',
        !overdue && !today && 'text-text-secondary',
        className
      )}
    >
      {label}
    </span>
  )
}
