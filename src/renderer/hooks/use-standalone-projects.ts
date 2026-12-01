import { useCallback, useMemo } from 'react'
import { useProjects } from './use-projects'
import { useSetSyncedPreference, useSyncedPrefs } from './use-synced-prefs'
import { useAppConfig } from './use-app-config'
import { parentTaskId } from './use-work-mode'
import {
  filterOutStandalone,
  standaloneEntryToWrite,
  standaloneProjectIds,
  standaloneProjectKey,
} from '../../shared/standalone-projects'
import type { Project, Task } from '@/lib/vikunja-types'

/**
 * Standalone lists (docs/cross-app-semantics-v1.md section 25): projects whose tasks stay out of
 * passive views unless explicitly pulled out by a due date, time block, reminder, tag, or custom
 * list filter. Synced per account (`standalone.project.<id>`).
 */
export function useStandaloneProjects() {
  const { data: projects } = useProjects()
  const { snapshot } = useSyncedPrefs()
  const { data: config } = useAppConfig()
  const setPref = useSetSyncedPreference()
  const inboxId = config?.inbox_project_id || snapshot.inboxProjectId || 0

  const standaloneIds = useMemo<ReadonlySet<number>>(
    () => standaloneProjectIds(projects?.all ?? [], (id) => snapshot.values[standaloneProjectKey(id)], inboxId),
    [projects?.all, snapshot.values, inboxId],
  )

  const isStandalone = useCallback((projectId: number) => standaloneIds.has(projectId), [standaloneIds])

  const filterOut = useCallback(
    <T extends Task>(tasks: readonly T[], nest = false): T[] =>
      nest ? filterOutStandalone(tasks, standaloneIds, parentTaskId) : filterOutStandalone(tasks, standaloneIds),
    [standaloneIds],
  )

  const setStandalone = useCallback(
    (project: Pick<Project, 'id' | 'parent_project_id'>, want: boolean) => {
      if (project.id === inboxId) return
      const parentId = project.parent_project_id ?? 0
      const parentIsStandalone = parentId > 0 && parentId !== inboxId && standaloneIds.has(parentId)
      const value = standaloneEntryToWrite(want, parentIsStandalone)
      setPref.mutate({ key: standaloneProjectKey(project.id), value })
    },
    [inboxId, standaloneIds, setPref],
  )

  return { standaloneIds, isStandalone, filterOut, setStandalone }
}
