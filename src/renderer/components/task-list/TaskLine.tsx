import type { ReactNode } from 'react'
import { cn } from '@/lib/cn'

interface TaskLineProps {
  title: string
  titleClassName?: string
  /** Before the title. */
  lead?: ReactNode
  /** The trailing cluster, the date last. */
  children: ReactNode
  /** Whether the cluster's date says no more than a day or a time (`dueIsShort`). */
  short: boolean
}

/**
 * A short task row of the reviews: the title on one line, with the date where a task row has it
 * (design-system section 4). The title is cut off before a short date; a longer one that does not fit
 * beside it goes to the right end of the next line.
 */
export function TaskLine({ title, titleClassName, lead, children, short }: TaskLineProps) {
  return (
    <span className="flex min-w-0 items-center gap-2">
      {lead}
      <span className={cn('flex min-w-0 flex-1 items-center gap-x-1.5', !short && 'flex-wrap')}>
        <span className={cn('min-w-0 truncate text-task-title text-[var(--text-primary)]', short ? 'flex-1' : 'flex-auto', titleClassName)}>{title}</span>
        <span className="ml-auto inline-flex max-w-full shrink-0 items-center gap-2 empty:hidden">{children}</span>
      </span>
    </span>
  )
}
