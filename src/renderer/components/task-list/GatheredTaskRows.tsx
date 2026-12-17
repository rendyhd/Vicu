import { useEffect, useId, useMemo } from 'react'
import { SortableContext } from '@dnd-kit/sortable'
import type { Task } from '@/lib/vikunja-types'
import { verticalListSortingStrategyForeignSafe } from '@/lib/sortable-strategy'
import { useReorderStore } from '@/stores/reorder-store'
import { canTradeInGathered, type GatheredOrder } from '../../../shared/gathered-order'
import { TaskRow } from './TaskRow'
import { TaskRowGroup } from './TaskRowGroup'

/**
 * The rows of one group of a list that gathers tasks from projects, sorted by `order` (cross-app
 * semantics 12.7). A row that can trade places with the one above or below it is dragged and stepped
 * like in its project, and gets its new place there.
 */
export function GatheredTaskRows({ tasks, order }: { tasks: Task[]; order: GatheredOrder }) {
  const key = useId()
  const setGatheredList = useReorderStore((s) => s.setGatheredList)
  useEffect(() => setGatheredList(key, { tasks, order }), [key, tasks, order, setGatheredList])
  useEffect(() => () => setGatheredList(key, null), [key, setGatheredList])

  const movable = useMemo(() => {
    const ids = new Set<number>()
    // A row just completed stays a moment, between rows that still trade places.
    const open = tasks.filter((task) => !task.done)
    for (let i = 1; i < open.length; i++) {
      if (canTradeInGathered(order, open[i - 1], open[i])) ids.add(open[i - 1].id).add(open[i].id)
    }
    return ids
  }, [tasks, order])
  const items = useMemo(() => (movable.size > 0 ? tasks.map((task) => `task-${task.id}`) : []), [movable, tasks])

  if (tasks.length === 0) return null
  return (
    <SortableContext items={items} strategy={verticalListSortingStrategyForeignSafe}>
      <TaskRowGroup>
        {tasks.map((task) => <TaskRow key={task.id} task={task} sortable={movable.has(task.id)} inSortableList />)}
      </TaskRowGroup>
    </SortableContext>
  )
}
