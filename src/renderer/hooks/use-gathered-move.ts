import { useCallback } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { applyReorderToCache, useReorderTask, type ReorderSnapshot } from './use-task-mutations'
import { listPositionsKey, listPositionsQuery, type ListPositions } from '@/lib/list-positions'
import { isTempTaskId } from '@/lib/pending-cache'
import { planDropInProject } from '@/lib/reorder-positions'
import { refreshTasks } from '@/lib/task-refresh'
import type { Task } from '@/lib/vikunja-types'
import type { GatheredList } from '@/stores/reorder-store'
import { toast } from '@/stores/toast-store'
import { canTradeInGathered, dropOrderOf } from '../../shared/gathered-order'
import { t } from '../../shared/i18n'

export interface GatheredMove {
  list: GatheredList
  taskId: number
  /** The rows of the list with the task in its new place. */
  displayed: readonly Task[]
  /** Runs the cache write that shows the new order (a drop renders it in the same tick). */
  commit?: (write: () => void) => void
  onMoved?: () => void
}

/**
 * Moves a task of a list that gathers tasks from projects: it gets a new place in its project's own
 * list (cross-app semantics 12.7), so every view of that project shows the new order.
 */
export function useGatheredMove(): (move: GatheredMove) => void {
  const qc = useQueryClient()
  const { mutate: reorder } = useReorderTask()
  // A mutation, so a failure is said the way a failed move is.
  const { mutate: read } = useMutation({
    meta: { action: t('errors.actions.moveTask') },
    mutationFn: (projectId: number) => qc.fetchQuery({ ...listPositionsQuery(qc, projectId), staleTime: 0 }),
  })

  return useCallback((move: GatheredMove) => {
    const { list, taskId, displayed, commit = (write) => write(), onMoved } = move
    const task = displayed.find((row) => row.id === taskId)
    if (!task) return
    if (isTempTaskId(taskId)) {
      // Positions are not queued offline.
      toast.info(t('taskActions.notSyncedReorder'))
      return
    }
    const rows = displayed.filter((row) => row.id === taskId || canTradeInGathered(list.order, task, row))
    const dueDates = new Map(rows.map((row) => [row.id, row.due_date]))

    /** False when the project's list, as it was read, does not hold the task. */
    const apply = (known: ListPositions): boolean => {
      // A due date changed here may be newer than the list that was read.
      const listed = known.tasks.map((entry) => (dueDates.has(entry.id) ? { ...entry, due_date: dueDates.get(entry.id) } : entry))
      const plan = planDropInProject(listed, rows, taskId, dropOrderOf(list.order, task.project_id))
      if (!plan || known.viewId === null) return false
      const { position, renumbered } = plan
      if (renumbered.length === 0 && known.tasks.some((entry) => entry.id === taskId && entry.position === position)) return true
      let applied: ReorderSnapshot | undefined
      commit(() => { applied = applyReorderToCache(qc, { taskId, position, renumbered }) })
      reorder({ taskId, viewId: known.viewId, position, renumbered, applied }, { onSuccess: onMoved })
      return true
    }

    const known = qc.getQueryData<ListPositions>(listPositionsKey(task.project_id))
    if (known && apply(known)) return
    read(task.project_id, {
      onSuccess: (fresh) => {
        if (apply(fresh)) return
        if (fresh.viewId === null) toast.info(t('taskActions.noListView'))
        // The project does not list the task any more: the view showed it from before.
        else refreshTasks(qc)
      },
    })
  }, [qc, reorder, read])
}
