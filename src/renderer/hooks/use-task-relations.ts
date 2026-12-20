import { t } from '../../shared/i18n'
import { useCallback } from 'react'
import { useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { api } from '@/lib/api'
import { apiError } from '@/lib/mutation-errors'
import { mapTaskInCaches, restoreTaskCaches, snapshotTaskCaches, type TaskCacheSnapshot } from '@/lib/pending-cache'
import { toast } from '@/stores/toast-store'
import type { Task } from '@/lib/vikunja-types'
import { INVERSE_KIND, RELATION_KINDS, relationRefusal, relationWrite } from '../../shared/relation-picking'

// Adding and removing relations in the card (cross-app semantics 3.10, "Editing"). Blocked by, and
// Blocking written as Blocked by on the other task, go through the main process write gate (queued
// offline, the path Pro's After uses); the other kinds are sent at once. Either way both tasks show
// the change at once and take it back when it is refused.

type Related = Pick<Task, 'id' | 'title' | 'done' | 'project_id' | 'due_date'>

interface RelationVars {
  task: Related
  other: Related
  kind: string
  add: boolean
}

function stub(task: Related): Task {
  return { id: task.id, title: task.title, done: task.done, project_id: task.project_id, due_date: task.due_date } as Task
}

function setRelation(qc: QueryClient, taskId: number, kind: string, other: Related, add: boolean) {
  mapTaskInCaches(qc, taskId, (current) => {
    const related = { ...(current.related_tasks ?? {}) } as Record<string, Task[]>
    const rest = (related[kind] ?? []).filter((entry) => entry.id !== other.id)
    related[kind] = add ? [...rest, stub(other)] : rest
    return { ...current, related_tasks: related as Task['related_tasks'] }
  })
}

/** Both sides of `task` → `other` as `kind`, as the server keeps them. */
function showBoth(qc: QueryClient, { task, other, kind, add }: RelationVars) {
  setRelation(qc, task.id, kind, other, add)
  const inverse = INVERSE_KIND[kind]
  if (inverse) setRelation(qc, other.id, inverse, task, add)
}

export function useTaskRelations() {
  const qc = useQueryClient()
  const mutation = useMutation<void, Error, RelationVars, { snapshot: TaskCacheSnapshot }>({
    meta: { action: t('errors.actions.changeTaskRelations') },
    mutationFn: async ({ task, other, kind, add }: RelationVars) => {
      const write = relationWrite(task.id, kind, other.id)
      const writer = write.taskId === task.id ? task : other
      if (write.kind === RELATION_KINDS.BLOCKED) {
        const result = add
          ? await api.addAfter(write.taskId, write.otherId, writer.title)
          : await api.removeAfter(write.taskId, write.otherId, writer.title)
        if (!result.success) throw apiError(result)
        return
      }
      if (write.taskId < 0 || write.otherId < 0) {
        throw new Error(t('task.relations.offlineNeedsSync'))
      }
      const result = add
        ? await api.createTaskRelation(write.taskId, write.otherId, write.kind)
        : await api.deleteTaskRelation(write.taskId, write.kind, write.otherId)
      if (!result.success) throw apiError(result)
    },
    onMutate: async (vars) => {
      for (const key of ['tasks', 'view-tasks', 'section-tasks', 'task-detail']) await qc.cancelQueries({ queryKey: [key] })
      const snapshot = snapshotTaskCaches(qc)
      showBoth(qc, vars)
      return { snapshot }
    },
    onError: (_error, _vars, context) => {
      if (context?.snapshot) restoreTaskCaches(qc, context.snapshot)
    },
  })
  const { mutate } = mutation

  /** Adds `other` to `task` as `kind`; nothing when the rules refuse it. */
  const add = useCallback(
    (task: Task, other: Related, kind: string) => {
      if (relationRefusal(task, other.id, kind) !== null) return
      const write = relationWrite(task.id, kind, other.id)
      if (write.kind !== RELATION_KINDS.BLOCKED && (write.taskId < 0 || write.otherId < 0)) {
        toast.error(t('task.relations.offlineNeedsSync'))
        return
      }
      mutate({ task, other, kind, add: true })
    },
    [mutate],
  )
  const remove = useCallback(
    (task: Task, other: Related, kind: string) => mutate({ task, other, kind, add: false }),
    [mutate],
  )
  return { add, remove }
}
