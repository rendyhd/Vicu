import { priorityName } from '@/lib/rule-words'
import { cn } from '@/lib/cn'
import { PRIORITY_DOT, PRIORITY_DOT_RIM, PRIORITY_MARK_VIEWBOX, priorityMark } from '../../../shared/priority-mark-svg'

interface PriorityMarkProps {
  priority: number
  className?: string
  /** Decorative (next to its own text name, as in the pickers): hidden from assistive technology. */
  decorative?: boolean
}

/** The priority mark: a dot in the colour of the level. Nothing for priority 0. */
export function PriorityMark({ priority, className, decorative = false }: PriorityMarkProps) {
  const spec = priorityMark(priority)
  if (!spec) return null
  return (
    <svg
      width={14}
      height={14}
      viewBox={`0 0 ${PRIORITY_MARK_VIEWBOX} ${PRIORITY_MARK_VIEWBOX}`}
      className={cn('shrink-0', className)}
      data-priority-mark="dot"
      {...(decorative ? { 'aria-hidden': true } : { role: 'img', 'aria-label': priorityName(priority) })}
    >
      <circle {...PRIORITY_DOT} fill={`var(${spec.fillVar})`} stroke={`var(${spec.rimVar})`} strokeWidth={PRIORITY_DOT_RIM} />
    </svg>
  )
}
