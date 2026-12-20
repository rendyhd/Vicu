import { useEffect } from 'react'
import { useNavigate, useParams } from '@tanstack/react-router'
import { api } from '@/lib/api'
import { openTaskInApp } from '@/lib/open-task'
import { toast } from '@/stores/toast-store'
import { parsePositiveTaskId } from '../../shared/task-links'

/**
 * Target route for Vicu web task links (`/task/<id>` rewritten to `/#/task/<id>`).
 * Resolves the task via `openTaskInApp`, replaces this history entry with the task's list, and
 * expands the task row (or opens it in a standalone card if hidden by list filters).
 */
export function TaskLinkView() {
  const { taskId } = useParams({ from: '/task/$taskId' })
  const navigate = useNavigate()

  useEffect(() => {
    const id = parsePositiveTaskId(taskId)
    if (id === null) {
      void navigate({ to: '/inbox', replace: true })
      return
    }
    let active = true
    void openTaskInApp(
      {
        fetchTask: (targetId) => api.fetchTaskById(targetId),
        inboxProjectId: async () => (await api.getConfig())?.inbox_project_id ?? 0,
        navigate: (route) => {
          if (active) void navigate({ ...route, replace: true })
        },
        notify: (message) => {
          if (!active) return
          toast.error(message)
          void navigate({ to: '/inbox', replace: true })
        },
        isActive: () => active,
      },
      id,
    )
    return () => {
      active = false
    }
  }, [taskId, navigate])

  return <div className="flex-1 bg-bg-page" />
}
