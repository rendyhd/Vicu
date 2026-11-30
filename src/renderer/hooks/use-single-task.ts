import { useQuery } from '@tanstack/react-query'
import { api } from '@/lib/api'
import type { Task } from '@/lib/vikunja-types'

/**
 * One task read by id, for a place that shows a task no list holds: the card a link opens when no
 * row took it, the requested task the Logbook places among its rows. It is a `['tasks', ...]` list
 * of one, so the optimistic changes, the open card's refresh and every invalidation keep it up to
 * date like the other lists (they map over every `tasks` query).
 */
export function singleTaskKey(id: number) {
  return ['tasks', 'single', id] as const
}

export function useSingleTask(id: number | null, initial?: Task | null) {
  return useQuery({
    queryKey: singleTaskKey(id ?? 0),
    enabled: id !== null && id > 0,
    queryFn: async (): Promise<Task[]> => {
      const result = await api.fetchTaskById(id!)
      if (!result.success) throw new Error(result.error)
      return [result.data]
    },
    ...(initial && initial.id === id ? { initialData: [initial], initialDataUpdatedAt: Date.now() } : {}),
    // It was just read by whoever asked for it.
    staleTime: 30_000,
  })
}
