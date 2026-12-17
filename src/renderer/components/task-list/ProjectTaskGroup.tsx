import type { Task } from '@/lib/vikunja-types'
import { openCount, showsGroupHeader } from '@/lib/list-sections'
import { ListSectionHeader } from './ListSectionHeader'
import { GatheredTaskRows } from './GatheredTaskRows'
import type { GatheredOrder } from '../../../shared/gathered-order'

interface ProjectTaskGroupProps {
  level: 1 | 2
  name: string
  /** The project colour (`#RRGGBB`), if it has one. */
  color?: string
  tasks: Task[]
  /** How the list is ordered, and so which rows can be dragged (cross-app semantics 12.7). */
  order: GatheredOrder
}

/**
 * The tasks of one project inside a list view: always shows a header with the open count and the
 * project dot for every non-empty group, including a single task.
 */
export function ProjectTaskGroup({ level, name, color, tasks, order }: ProjectTaskGroupProps) {
  if (!showsGroupHeader(tasks)) return null
  return (
    <div>
      <ListSectionHeader level={level} title={name} count={openCount(tasks)} dotColor={color ?? ''} />
      <GatheredTaskRows tasks={tasks} order={order} />
    </div>
  )
}
