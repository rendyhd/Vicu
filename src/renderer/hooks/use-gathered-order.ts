import { useCallback, useEffect, useMemo, useRef } from 'react'
import { useQueries, useQueryClient, type UseQueryResult } from '@tanstack/react-query'
import { useProjects } from './use-projects'
import { useTaskOrderResolver } from './use-task-order'
import { invalidateListPositions, listPositionsQuery, type ListPositions } from '@/lib/list-positions'
import { isTempTaskId } from '@/lib/pending-cache'
import type { Task } from '@/lib/vikunja-types'
import { projectsByPosition, sortGathered, type GatheredOrder } from '../../shared/gathered-order'
import type { CustomListSortKey } from '../../shared/custom-list-sort'

export interface Gathered {
  order: GatheredOrder
  /** A sorted copy: the list's own sort, then the projects as they list their tasks. */
  sort: (rows: readonly Task[]) => Task[]
}

const dataOf = (results: UseQueryResult<ListPositions>[]) => results.map((result) => result.data)

/**
 * The order of a view that gathers tasks from projects (cross-app semantics 12.7). `rows` are the
 * tasks the view shows, in any order, and `sort` its own keys (a constant or a memoized list). Reads
 * the positions of the projects whose order they decide; until those are known such rows tie and are
 * listed by id.
 */
export function useGatheredOrder(rows: readonly Task[], sort: readonly CustomListSortKey[]): Gathered {
  const qc = useQueryClient()
  const orderOf = useTaskOrderResolver()
  const { data: projects } = useProjects()
  const titles = useMemo(() => new Map((projects?.all ?? []).map((project) => [project.id, project.title])), [projects?.all])
  const order = useMemo<GatheredOrder>(
    () => ({ sort, orderOf, titleOf: (id) => titles.get(id) ?? '' }),
    [sort, orderOf, titles],
  )

  const projectIds = useMemo(() => [...projectsByPosition(rows, order)].sort((a, b) => a - b), [rows, order])
  const listed = useQueries({
    queries: projectIds.map((projectId) => listPositionsQuery(qc, projectId)),
    combine: dataOf,
  })

  // A task that came into a project after its list was read: that list is read again, once for each task.
  const asked = useRef(new Set<number>())
  useEffect(() => {
    const again = new Set<number>()
    for (const row of rows) {
      if (row.done || isTempTaskId(row.id) || asked.current.has(row.id)) continue
      const index = projectIds.indexOf(row.project_id)
      const known = index === -1 ? undefined : listed[index]
      if (!known || known.viewId === null || known.tasks.some((task) => task.id === row.id)) continue
      asked.current.add(row.id)
      again.add(row.project_id)
    }
    for (const projectId of again) invalidateListPositions(qc, projectId)
  }, [rows, projectIds, listed, qc])

  const positions = useMemo(() => {
    const byProject = new Map<number, Map<number, number>>()
    for (let i = 0; i < projectIds.length; i++) {
      const list = listed[i]
      if (!list) continue
      const map = new Map<number, number>()
      for (const task of list.left ?? []) map.set(task.id, task.position)
      for (const task of list.tasks ?? []) map.set(task.id, task.position)
      byProject.set(projectIds[i], map)
    }
    return byProject
  }, [projectIds, listed])

  const sorted = useCallback(
    (tasks: readonly Task[]) => sortGathered(tasks, order, (task) => positions.get(task.project_id)?.get(task.id)),
    [order, positions],
  )
  return useMemo(() => ({ order, sort: sorted }), [order, sorted])
}
