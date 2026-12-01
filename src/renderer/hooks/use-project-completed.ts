import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useQueries, type UseQueryResult } from '@tanstack/react-query'
import { api } from '@/lib/api'
import {
  projectDoneCount,
  projectDoneCountPlan,
  projectDoneHasMore,
  projectDoneLabelFilter,
  projectDonePageParams,
  projectDoneRows,
} from '@/lib/project-completed'
import type { Task } from '@/lib/vikunja-types'
import { useProjects } from './use-projects'
import { useSetSyncedPreference, useSyncedPrefs } from './use-synced-prefs'
import { parentTaskId, useWorkMode } from './use-work-mode'
import { PROJECTS_SHOW_DONE_KEY, projectsShowDoneValue, readProjectsShowDone } from '../../shared/synced-prefs'
import { workModeClause } from '../../shared/work-scope'
import { activeProjectTreeIds } from '../../shared/standalone-projects'

/**
 * "Show completed tasks" (Settings, Projects; cross-app semantics 12.6, synced as
 * `projects.show_done`): on writes `true`, off writes `null`, so the reset reaches every device.
 */
export function useShowDoneSetting() {
  const { snapshot } = useSyncedPrefs()
  const set = useSetSyncedPreference()
  return {
    on: readProjectsShowDone(snapshot.values[PROJECTS_SHOW_DONE_KEY]),
    setOn: (on: boolean) => set.mutate({ key: PROJECTS_SHOW_DONE_KEY, value: projectsShowDoneValue(on) }),
  }
}

function combinePages(results: UseQueryResult<Task[], Error>[]) {
  const last = results[results.length - 1]
  return {
    pages: results.map((result) => result.data),
    refetchAll: () => { for (const result of results) void result.refetch() },
    isLoading: results[0]?.isLoading ?? false,
    error: results.find((result) => result.isError)?.error ?? null,
    isLoadingMore: results.length > 1 && !!last && last.data === undefined && last.isFetching,
    failed: results.find((result) => result.isError) ?? null,
  }
}

/**
 * The rolled-up completed task count of `projectId` and its active descendant sections (contract
 * 12.6 & 25.4), respecting the Work and Personal mode. Uses the cached per-project done totals so
 * hidden carrier tasks are subtracted accurately for every project in the tree.
 */
export function useProjectTreeDoneCount(projectId: number, showAll = false, enabled = true): number | undefined {
  const { data: projectData } = useProjects()
  const work = useWorkMode()
  const mode = showAll ? 'all' : work.mode
  const treeIds = useMemo(
    () => activeProjectTreeIds(projectId, projectData?.all ?? []),
    [projectId, projectData?.all],
  )
  const plans = useMemo(
    () => treeIds.map((id) => ({ id, plan: projectDoneCountPlan(id, work.scope, mode) })),
    [treeIds, work.scope, mode],
  )

  const allQueries = useQueries({
    queries: plans.map(({ id, plan }) => ({
      queryKey: ['project-counts', id, 'done'] as const,
      queryFn: async () => {
        const result = await api.countProjectTasks(id, true)
        if (!result.success) throw new Error(result.error)
        return result.data
      },
      enabled: enabled && (plan.kind === 'all' || plan.kind === 'allButLabelled'),
      staleTime: 60_000,
      retry: false,
      meta: { silent: true },
    })),
  })

  const labelledQueries = useQueries({
    queries: plans.map(({ id, plan }) => {
      const label = plan.kind === 'labelled' || plan.kind === 'allButLabelled' ? plan.label : null
      return {
        queryKey: ['project-counts', id, 'done', 'label', label] as const,
        queryFn: async () => {
          const result = await api.countTasks(projectDoneLabelFilter(id, label!))
          if (!result.success) throw new Error(result.error)
          return result.data
        },
        enabled: enabled && label !== null,
        staleTime: 60_000,
        retry: false,
        meta: { silent: true },
      }
    }),
  })

  if (!enabled) return undefined
  let total = 0
  for (let i = 0; i < plans.length; i++) {
    const part = projectDoneCount(plans[i].plan, allQueries[i]?.data, labelledQueries[i]?.data)
    if (part === undefined) return undefined
    total += part
  }
  return total
}

/**
 * A project's Completed row: how many done tasks the project and its active descendant sections
 * have, and, while `open`, those tasks a page at a time, newest completion first. It follows the
 * Work and Personal mode as the Logbook does (section 22; `showAll` is the project screen's "Show"
 * of the other mode's tasks). `shownAbove` are the rows the open list already shows (a task held
 * there after its completion).
 */
export function useProjectCompleted(projectId: number, open: boolean, shownAbove: ReadonlySet<number>, showAll = false) {
  const { data: projectData } = useProjects()
  const work = useWorkMode()
  const mode = showAll ? 'all' : work.mode
  const treeIds = useMemo(
    () => activeProjectTreeIds(projectId, projectData?.all ?? []),
    [projectId, projectData?.all],
  )
  const { clause } = useMemo(() => workModeClause(work.scope, mode), [work.scope, mode])
  const count = useProjectTreeDoneCount(projectId, showAll, true)
  const anyPossible = useMemo(
    () => treeIds.some((id) => projectDoneCountPlan(id, work.scope, mode).kind !== 'none'),
    [treeIds, work.scope, mode],
  )

  // The tasks, only while the row is open. Each page is an ordinary `['tasks', params]` query, so a
  // reopen updates it in place like every other list.
  const [pageCount, setPageCount] = useState(1)
  const listed = open && anyPossible
  const { pages, refetchAll, isLoading, error, isLoadingMore, failed } = useQueries({
    queries: Array.from({ length: listed ? pageCount : 0 }, (_, index) => {
      const params = projectDonePageParams(treeIds, clause, index + 1)
      return {
        queryKey: ['tasks', params] as const,
        queryFn: async (): Promise<Task[]> => {
          const result = await api.fetchTasks(params)
          if (!result.success) throw new Error(result.error)
          return result.data ?? []
        },
      }
    }),
    combine: combinePages,
  })

  // A completion or a reopen elsewhere changes the count; the open list follows it.
  const lastCount = useRef(count)
  const refetchRef = useRef(refetchAll)
  refetchRef.current = refetchAll
  useEffect(() => {
    const before = lastCount.current
    lastCount.current = count
    if (listed && before !== undefined && count !== undefined && before !== count) refetchRef.current()
  }, [count, listed])

  const tasks = useMemo(() => {
    const rows = projectDoneRows(pages, shownAbove)
    return mode === 'all' ? rows : work.filter(rows, parentTaskId)
  }, [pages, shownAbove, mode, work.filter])

  const hasMore = listed && projectDoneHasMore(pages)
  const loadMore = useCallback(() => {
    if (hasMore) setPageCount((value) => value + 1)
  }, [hasMore])
  const retry = useCallback(() => { void failed?.refetch() }, [failed])

  return { count, treeIds, tasks, isLoading: listed && isLoading, isLoadingMore, error, hasMore, loadMore, retry }
}
