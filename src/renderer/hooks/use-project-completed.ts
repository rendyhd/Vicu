import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useQueries, useQueryClient, type UseQueryResult } from '@tanstack/react-query'
import { api } from '@/lib/api'
import {
  PROJECT_DONE_MAX_TOP_UP_PAGES,
  PROJECT_DONE_PAGE_SIZE,
  excludedDoneFromShownAbove,
  openOrHeldParentIds,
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
 * hidden carrier tasks are subtracted accurately for every project in the tree, and subtracts
 * done tasks already held above or nested under open/held parents.
 */
export function useProjectTreeDoneCount(
  projectId: number,
  showAll = false,
  enabled = true,
  shownAbove?: readonly Task[],
): number | undefined {
  const qc = useQueryClient()
  const { data: projectData } = useProjects()
  const work = useWorkMode()
  const mode = showAll ? 'all' : work.mode
  const treeIds = useMemo(
    () => activeProjectTreeIds(projectId, projectData?.all ?? []),
    [projectId, projectData?.all],
  )
  const treeIdSet = useMemo(() => new Set(treeIds), [treeIds])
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

  // Subtract completed subtasks of open/held parents (and held done tasks) known from shownAbove
  // or from cached project task queries when invoked outside the project view (e.g. ProjectMenu).
  const openTasks = shownAbove ?? treeIds.flatMap((id) =>
    qc.getQueriesData<Task[]>({ queryKey: ['view-tasks', id] }).flatMap(([, list]) => list ?? []),
  )
  const excluded = excludedDoneFromShownAbove(openTasks, treeIdSet, (task) => mode === 'all' || work.passes(task))
  return Math.max(0, total - excluded)
}

/**
 * A project's Completed row: how many eligible done tasks the project and its active descendant
 * sections have, and, while `open`, those tasks a page at a time, newest completion first. It
 * follows the Work and Personal mode as the Logbook does (section 22; `showAll` is the project
 * screen's "Show" of the other mode's tasks). `shownAbove` are the tasks the open list above shows
 * (held completed rows and open parents whose completed subtasks are excluded from Completed).
 */
export function useProjectCompleted(projectId: number, open: boolean, shownAbove: readonly Task[], showAll = false) {
  const { data: projectData } = useProjects()
  const work = useWorkMode()
  const mode = showAll ? 'all' : work.mode
  const treeIds = useMemo(
    () => activeProjectTreeIds(projectId, projectData?.all ?? []),
    [projectId, projectData?.all],
  )
  const { clause } = useMemo(() => workModeClause(work.scope, mode), [work.scope, mode])
  const rawCount = useProjectTreeDoneCount(projectId, showAll, true, shownAbove)
  const anyPossible = useMemo(
    () => treeIds.some((id) => projectDoneCountPlan(id, work.scope, mode).kind !== 'none'),
    [treeIds, work.scope, mode],
  )

  const shownIds = useMemo(() => new Set(shownAbove.map((task) => task.id)), [shownAbove])
  const openOrHeldIds = useMemo(() => openOrHeldParentIds(shownAbove), [shownAbove])

  // The tasks, only while the row is open. Each page is an ordinary `['tasks', params]` query, so a
  // reopen updates it in place like every other list.
  const [steps, setSteps] = useState(1)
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
  const lastCount = useRef(rawCount)
  const refetchRef = useRef(refetchAll)
  refetchRef.current = refetchAll
  useEffect(() => {
    const before = lastCount.current
    lastCount.current = rawCount
    if (listed && before !== undefined && rawCount !== undefined && before !== rawCount) refetchRef.current()
  }, [rawCount, listed])

  const tasks = useMemo(() => {
    const rows = projectDoneRows(pages, shownIds, openOrHeldIds)
    return mode === 'all' ? rows : work.filter(rows, parentTaskId)
  }, [pages, shownIds, openOrHeldIds, mode, work.filter])

  const hasMore = listed && projectDoneHasMore(pages)
  const wantedRows = steps * PROJECT_DONE_PAGE_SIZE
  const maxPagesForSteps = steps + PROJECT_DONE_MAX_TOP_UP_PAGES - 1
  // When filtered subtasks of open parents thin out a server page, pull the next page(s) up to the cap.
  useEffect(() => {
    if (listed && hasMore && !isLoading && !isLoadingMore && !error && tasks.length < wantedRows && pageCount < maxPagesForSteps) {
      setPageCount((value) => value + 1)
    }
  }, [listed, hasMore, isLoading, isLoadingMore, error, tasks.length, wantedRows, pageCount, maxPagesForSteps])

  // Remember when opening and loading every page proved 0 eligible rows for this rawCount, so
  // collapsing does not bounce back to rawCount > 0 and flash/collapse in a loop.
  const emptyKey = rawCount !== undefined ? `${projectId}:${mode}:${rawCount}` : null
  const [provedEmptyKey, setProvedEmptyKey] = useState<string | null>(null)
  const verifiedEmptyNow = listed && !isLoading && !error && !hasMore && tasks.length === 0
  useEffect(() => {
    if (verifiedEmptyNow && emptyKey !== null && provedEmptyKey !== emptyKey) {
      setProvedEmptyKey(emptyKey)
    } else if (provedEmptyKey !== null && provedEmptyKey !== emptyKey) {
      setProvedEmptyKey(null)
    }
  }, [verifiedEmptyNow, emptyKey, provedEmptyKey])

  // Once every page is loaded, tasks.length is exact; otherwise keep at least what is already listed.
  const count = rawCount === undefined
    ? undefined
    : listed && !isLoading && !error && !hasMore
      ? tasks.length
      : emptyKey !== null && provedEmptyKey === emptyKey
        ? 0
        : Math.max(listed ? tasks.length : 0, rawCount)

  useEffect(() => {
    if (count === 0) {
      setSteps(1)
      setPageCount(1)
    }
  }, [count])

  const loadMore = useCallback(() => {
    if (!hasMore) return
    setSteps((value) => value + 1)
    setPageCount((value) => value + 1)
  }, [hasMore])
  const retry = useCallback(() => { void failed?.refetch() }, [failed])

  return { count, treeIds, tasks, isLoading: listed && isLoading, isLoadingMore, error, hasMore, loadMore, retry }
}
