import { t } from '../../shared/i18n'
import { useMemo } from 'react'
import { keepPreviousData, useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { api } from '@/lib/api'
import { apiError } from '@/lib/mutation-errors'
import { isTempTaskId } from '@/lib/pending-cache'
import {
  fetchProjectViewsOrThrow,
  fetchSubtaskPositions,
  orderableSubtaskIds,
  type SubtaskPositionEntry,
} from '@/lib/subtask-positions'
import type { ProjectView, Task } from '@/lib/vikunja-types'
import {
  hasLegacyOrder,
  hasSubtaskPosition,
  orderSubtasks,
  orderViewOf,
  planSubtaskMove,
  subtaskOrderKey,
  type SubtaskOrderPlan,
} from '../../shared/subtask-order'
import type { SyncedPrefsSnapshot } from '../../shared/synced-prefs'
import { SYNCED_PREFS_QUERY_KEY, writeSyncedPrefs } from './use-synced-prefs'

/** The query of a parent's subtask positions: `['subtask-positions', parentId, viewId, ids]`. */
export const SUBTASK_POSITIONS_KEY = 'subtask-positions'

export function subtaskPositionsKey(parentId: number) {
  return [SUBTASK_POSITIONS_KEY, parentId] as const
}

export interface SubtaskPositions {
  /** The order view of the parent's project (section 19.1), null while unknown or when it has none. */
  viewId: number | null
  /** What the order view said about each subtask it holds. */
  byId: ReadonlyMap<number, SubtaskPositionEntry>
  /** The ids the last answer was read for: a subtask among them has been read. */
  readIds: ReadonlySet<number>
}

const EMPTY: SubtaskPositionEntry[] = []

/**
 * The positions of `parent`'s subtasks in its project's order view (cross-app semantics 19.1): one
 * request for the subtasks in the parent's project, read again when the subtasks change and by the
 * open card's 15-second reading (19.5).
 */
export function useSubtaskPositions(parent: Task, subtasks: readonly Task[]): SubtaskPositions {
  const projectId = parent.project_id
  const known = projectId > 0 && !isTempTaskId(parent.id)
  const viewsQuery = useQuery({
    queryKey: ['project-views', projectId],
    queryFn: () => fetchProjectViewsOrThrow(projectId),
    enabled: known,
    staleTime: Infinity,
  })
  const viewId = useMemo(() => (viewsQuery.data ? orderViewOf(viewsQuery.data) : null), [viewsQuery.data])
  const ids = orderableSubtaskIds(parent, subtasks)
  const idsKey = ids.join(',')
  const query = useQuery({
    queryKey: [SUBTASK_POSITIONS_KEY, parent.id, viewId, idsKey],
    queryFn: () => fetchSubtaskPositions(projectId, viewId!, idsKey ? idsKey.split(',').map(Number) : []),
    enabled: known && viewId !== null && ids.length > 0,
    // While a new subtask's ids are read, the others keep their order.
    placeholderData: keepPreviousData,
    staleTime: 30_000,
  })
  const entries = query.data ?? EMPTY
  const byId = useMemo(() => new Map(entries.map((entry) => [entry.id, entry])), [entries])
  const readFor = query.isPlaceholderData ? '' : idsKey
  const readIds = useMemo(() => new Set(readFor ? readFor.split(',').map(Number) : []), [readFor])
  return { viewId, byId, readIds }
}

interface MoveVariables {
  plan: SubtaskOrderPlan
  viewId: number
}

/**
 * Writes a move, a sort or Done to the end (section 19.1): each position with the order view's id,
 * one at a time, through the main process's serial writes; then the version 1 entry `null` when it
 * still ordered the list. Positions are per view and are not queued offline (as a task reorder): a
 * failure puts the positions back and says so.
 */
export function useMoveSubtasks(parentId: number) {
  const qc = useQueryClient()
  return useMutation({
    meta: { action: t('errors.actions.moveSubtask') },
    mutationFn: async ({ plan, viewId }: MoveVariables) => {
      for (const write of plan.writes) {
        const result = await api.updateTaskPosition(write.id, viewId, write.position)
        if (!result.success) throw apiError(result)
      }
      if (plan.clearLegacy) await writeSyncedPrefs(qc, { [subtaskOrderKey(parentId)]: null })
    },
    onMutate: async ({ plan }: MoveVariables) => {
      await qc.cancelQueries({ queryKey: subtaskPositionsKey(parentId) })
      const previous = qc.getQueriesData<SubtaskPositionEntry[]>({ queryKey: subtaskPositionsKey(parentId) })
      const written = new Map(plan.writes.map((write) => [write.id, write.position]))
      qc.setQueriesData<SubtaskPositionEntry[]>({ queryKey: subtaskPositionsKey(parentId) }, (old) => {
        if (!old) return old
        const next = old.map((entry) => (written.has(entry.id) ? { ...entry, position: written.get(entry.id)! } : entry))
        const listed = new Set(old.map((entry) => entry.id))
        for (const [id, position] of written) if (!listed.has(id)) next.push({ id, position })
        return next
      })
      return { previous }
    },
    onError: (_error, _variables, context) => {
      for (const [key, data] of context?.previous ?? []) qc.setQueryData(key, data)
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: subtaskPositionsKey(parentId) })
    },
  })
}

// --- New subtasks go to the end (section 19.1, "New subtasks") ----------------------------------

/** One placement at a time per parent, so subtasks made in one go end up in the order they were made. */
const placing = new Map<number, Promise<void>>()

async function placeNow(qc: QueryClient, parentId: number, childId: number): Promise<void> {
  const read = await api.fetchTaskById(parentId)
  if (!read.success) return
  const parent = read.data
  const subtasks = (parent.related_tasks?.subtask as Task[] | undefined) ?? []
  const child = subtasks.find((st) => st.id === childId)
  if (!child || child.project_id !== parent.project_id) return
  const views = await qc.fetchQuery({
    queryKey: ['project-views', parent.project_id],
    queryFn: (): Promise<ProjectView[]> => fetchProjectViewsOrThrow(parent.project_id),
    staleTime: Infinity,
  })
  const viewId = orderViewOf(views)
  if (viewId === null) return
  const positions = new Map(
    (await fetchSubtaskPositions(parent.project_id, viewId, orderableSubtaskIds(parent, subtasks))).map((entry) => [entry.id, entry.position]),
  )
  const legacy = qc.getQueryData<SyncedPrefsSnapshot>(SYNCED_PREFS_QUERY_KEY)?.values[subtaskOrderKey(parentId)]
  const shown = orderSubtasks(subtasks, (st) => positions.get(st.id), legacy).map((st) => {
    const position = positions.get(st.id)
    return { id: st.id, position: hasSubtaskPosition(position) ? position : null, elsewhere: st.project_id !== parent.project_id }
  })
  const plan = planSubtaskMove(shown, childId, shown.length - 1, hasLegacyOrder(legacy))
  if (!plan || plan.writes.length === 0) return
  for (const write of plan.writes) {
    const result = await api.updateTaskPosition(write.id, viewId, write.position)
    if (!result.success) return
  }
  if (plan.clearLegacy) await writeSyncedPrefs(qc, { [subtaskOrderKey(parentId)]: null })
}

/**
 * Moves a subtask this app just made to the end of its parent's list, as Move to bottom does
 * (cross-app semantics 19.1, "New subtasks"): Vikunja puts a new task first in every view. Call it
 * once the subtask relation exists. Placements for one parent run one after another; a failure
 * leaves the subtask where Vikunja put it. Nothing to do for a task that has no server id yet.
 */
export function placeSubtaskAtEnd(qc: QueryClient, parentId: number, childId: number): Promise<void> {
  if (isTempTaskId(parentId) || isTempTaskId(childId)) return Promise.resolve()
  const next = (placing.get(parentId) ?? Promise.resolve())
    .then(() => placeNow(qc, parentId, childId))
    .catch(() => {})
    .finally(() => {
      void qc.invalidateQueries({ queryKey: subtaskPositionsKey(parentId) })
    })
  placing.set(parentId, next)
  void next.then(() => {
    if (placing.get(parentId) === next) placing.delete(parentId)
  })
  return next
}
