import type { Task } from '@/lib/vikunja-types'
import { openCount, showsGroupHeader } from '@/lib/list-sections'
import { ListSectionHeader } from './ListSectionHeader'
import { TaskRow } from './TaskRow'
import { TaskRowGroup } from './TaskRowGroup'

interface ProjectTaskGroupProps {
  level: 1 | 2
  name: string
  /** The project colour (`#RRGGBB`), if it has one. */
  color?: string
  tasks: Task[]
}

/**
 * The tasks of one project inside a list view: always shows a header with the open count and the
 * project dot for every non-empty group, including a single task.
 */
export function ProjectTaskGroup({ level, name, color, tasks }: ProjectTaskGroupProps) {
  if (!showsGroupHeader(tasks)) return null
  return (
    <div>
      <ListSectionHeader level={level} title={name} count={openCount(tasks)} dotColor={color ?? ''} />
      <TaskRowGroup>
        {tasks.map((task) => (
          <TaskRow key={task.id} task={task} />
        ))}
      </TaskRowGroup>
    </div>
  )
}
