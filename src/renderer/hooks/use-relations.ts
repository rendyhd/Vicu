import { t } from '../../shared/i18n'
import { useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { api } from '@/lib/api'
import { apiError } from '@/lib/mutation-errors'
import { mapTaskInCaches, restoreTaskCaches, snapshotTaskCaches, type TaskCacheSnapshot } from '@/lib/pending-cache'
import type { Task } from '@/lib/vikunja-types'

// Pro's "after" (cross-app semantics 21.2): a task waits on another through Vikunja's `blocked`
// relation (the server adds the inverse `blocking`). Each change is its own request through the main
// process write gate, queued offline (decision 24). The change shows at once in every cached list.

interface AfterVars {
  task: Pick<Task, 'id' | 'title'> & Partial<Pick<Task, 'done' | 'project_id' | 'due_date'>>
  /** The task it waits on, with the fields a row shows. */
  other: Pick<Task, 'id' | 'title' | 'done'> & Partial<Pick<Task, 'project_id' | 'due_date'>>
  add: boolean
}

type Related = { id: number; title?: string; done?: boolean; project_id?: number; due_date?: string | null }

function setSide(qc: QueryClient, taskId: number, kind: 'blocked' | 'blocking', other: Related, add: boolean) {
  mapTaskInCaches(qc, taskId, (current) => {
    const related = { ...(current.related_tasks ?? {}) } as Record<string, Related[]>
    const rest = (related[kind] ?? []).filter((entry) => entry.id !== other.id)
    related[kind] = add ? [...rest, other] : rest
    return { ...current, related_tasks: related as Task['related_tasks'] }
  })
}

export function useToggleAfter() {
  const qc = useQueryClient()
  return useMutation<void, Error, AfterVars, { snapshot: TaskCacheSnapshot }>({
    meta: { action: t('errors.actions.changeRelations') },
    mutationFn: async ({ task, other, add }: AfterVars) => {
      const result = add ? await api.addAfter(task.id, other.id, task.title) : await api.removeAfter(task.id, other.id, task.title)
      if (!result.success) throw apiError(result)
    },
    onMutate: async ({ task, other, add }) => {
      for (const key of ['tasks', 'view-tasks', 'section-tasks', 'task-detail']) await qc.cancelQueries({ queryKey: [key] })
      const snapshot = snapshotTaskCaches(qc)
      setSide(qc, task.id, 'blocked', { id: other.id, title: other.title, done: other.done, project_id: other.project_id, due_date: other.due_date }, add)
      setSide(qc, other.id, 'blocking', { id: task.id, title: task.title, done: task.done ?? false, project_id: task.project_id, due_date: task.due_date }, add)
      return { snapshot }
    },
    onError: (_error, _vars, context) => {
      if (context?.snapshot) restoreTaskCaches(qc, context.snapshot)
    },
  })
}

/** The open tasks a task waits on, as its cached copy lists them. */
export function blockersOf(task: Pick<Task, 'related_tasks'>): Related[] {
  const related = (task.related_tasks ?? {}) as Record<string, Related[] | undefined>
  return (related.blocked ?? []).filter((entry) => !entry.done)
}
