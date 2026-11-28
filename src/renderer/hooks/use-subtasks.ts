import { useQuery } from '@tanstack/react-query'
import { api } from '@/lib/api'
import type { Task } from '@/lib/vikunja-types'

/**
 * A task's direct subtasks, read with the task. `readOnOpen`: read again whenever a component that
 * shows them mounts (the open card, which also counts what changes after that; section 19.5).
 */
export function useSubtasks(taskId: number | null, { readOnOpen = false }: { readOnOpen?: boolean } = {}) {
  return useQuery({
    queryKey: ['task-detail', taskId],
    queryFn: async () => {
      const result = await api.fetchTaskById(taskId!)
      if (!result.success) throw new Error(result.error)
      const task = result.data as Task
      return (task.related_tasks?.subtask as Task[] | undefined) ?? []
    },
    enabled: taskId !== null,
    ...(readOnOpen ? { refetchOnMount: 'always' as const } : {}),
  })
}
