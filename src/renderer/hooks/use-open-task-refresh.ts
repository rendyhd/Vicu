import { useEffect, useRef } from 'react'
import { useQueryClient, type QueryClient } from '@tanstack/react-query'
import { api } from '@/lib/api'
import { createOpenTaskRefresh } from '@/lib/open-task-refresh'
import { isTempTaskId, mapTaskInCaches } from '@/lib/pending-cache'
import type { Task } from '@/lib/vikunja-types'
import { useOfflineStore } from '@/stores/offline-store'
import { subtaskPositionsKey } from './use-subtask-positions'

/** Changes to the task or one of its subtasks wait in the offline queue. */
function changesWaitFor(qc: QueryClient, taskId: number): boolean {
  const pending = useOfflineStore.getState().pendingTaskIds
  if (pending.size === 0) return false
  if (pending.has(taskId)) return true
  const subtasks = qc.getQueryData<Task[]>(['task-detail', taskId]) ?? []
  return subtasks.some((subtask) => pending.has(subtask.id))
}

/**
 * The task as a list holds it, with what the server has now. A list's own fields stay: its
 * position in that list's view and the comment counts a single-task read does not carry.
 */
export function withFreshTask(old: Task, fresh: Task): Task {
  return {
    ...old,
    ...fresh,
    position: old.position,
    bucket_id: old.bucket_id,
    comment_count: fresh.comment_count ?? old.comment_count,
    is_unread: fresh.is_unread ?? old.is_unread,
  }
}

/** One read of an open card: the task (with its subtasks) and its subtasks' positions. */
async function readOpenTask(qc: QueryClient, taskId: number): Promise<void> {
  const result = await api.fetchTaskById(taskId)
  if (!result.success) return
  // A change started while the read was out: its own refresh brings the server's answer.
  if (qc.isMutating() > 0 || changesWaitFor(qc, taskId)) return
  const fresh = result.data
  qc.setQueryData<Task[]>(['task-detail', taskId], (fresh.related_tasks?.subtask as Task[] | undefined) ?? [])
  mapTaskInCaches(qc, taskId, (old) => withFreshTask(old, fresh))
  await qc.invalidateQueries({ queryKey: subtaskPositionsKey(taskId) })
}

/**
 * Reads an open task card again every 15 seconds while the window is visible (cross-app semantics
 * 19.5; the timing is `lib/open-task-refresh.ts`). `isBusy` says whether the card holds unsaved
 * text or a subtask is being dragged; a tick is then skipped, as it is while a change is being sent
 * or waits in the offline queue.
 */
export function useOpenTaskRefresh(taskId: number, open: boolean, isBusy: () => boolean): void {
  const qc = useQueryClient()
  const busy = useRef(isBusy)
  busy.current = isBusy

  useEffect(() => {
    if (!open || isTempTaskId(taskId)) return
    const refresh = createOpenTaskRefresh({
      setTimer: (run, ms) => window.setTimeout(run, ms),
      clearTimer: (handle) => window.clearTimeout(handle as number),
      isVisible: () => document.visibilityState !== 'hidden',
      shouldSkip: () => busy.current() || qc.isMutating() > 0 || changesWaitFor(qc, taskId),
      read: () => readOpenTask(qc, taskId),
    })
    refresh.start()
    const onVisibility = () => refresh.visibilityChanged()
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      refresh.stop()
    }
  }, [open, taskId, qc])
}
