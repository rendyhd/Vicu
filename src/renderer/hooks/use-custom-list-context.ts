import { useMemo } from 'react'
import { useCollabMe, useSharedProjectIds } from './use-project-access'
import { useAvailability } from './use-availability'
import { useProLedger } from './use-pro-ledger'
import { usePro } from './use-pro'
import { useProjects } from './use-projects'
import { useAppConfig } from './use-app-config'
import { useSyncedPrefs } from './use-synced-prefs'
import { useStandaloneProjects } from './use-standalone-projects'
import { useTaskDone } from './use-task-done'
import type { CustomListContext } from '@/lib/custom-list-filter'
import { projectOnHold } from '../../shared/pro/prefs'
import { topLevelCategoryLookup } from '../../shared/project-categories'
import { WEEK_START_KEY, readWeekStart } from '../../shared/week-start'
import { locationReminderKey, readLocationReminderPref } from '../../shared/synced-prefs'

/**
 * What a custom list's conditions read besides the task: who you are and which projects are shared
 * (cross-app semantics 3.3), the location reminders (3.2), project hierarchy and categories (3.2),
 * and Pro's data (3.8). Pro's conditions are read Pro on or off, with what this device has: off,
 * the ledger and availability are not loaded, so they count as none (O5).
 */
export function useCustomListContext(): CustomListContext {
  const me = useCollabMe()
  const sharedProjectIds = useSharedProjectIds()
  const availabilityState = useAvailability()
  const { ledger } = useProLedger()
  const proOn = usePro().on
  const { data: projectData } = useProjects()
  const { data: config } = useAppConfig()
  const { snapshot: prefsSnapshot } = useSyncedPrefs()
  const { standaloneIds } = useStandaloneProjects()
  const { doneOf } = useTaskDone()
  const projects = projectData?.all
  const inboxProjectId = config?.inbox_project_id ?? null
  return useMemo<CustomListContext>(
    () => ({
      me: me?.id ?? null,
      isShared: (projectId) => sharedProjectIds.has(projectId),
      pro: {
        availability: availabilityState.on
          ? { of: (task) => availabilityState.of(task) ?? { available: true, reasons: [], next: false, blockers: [] }, cycles: availabilityState.cycles as number[] }
          : null,
        ledger: proOn ? ledger : null,
        projectOnHold: (projectId) => projectOnHold(prefsSnapshot.values, projectId),
      },
      // Where "this week" ends and what `/w` rounds to (section 2.1). A change of the setting is a new
      // context, so every list that reads it is evaluated again.
      weekStart: readWeekStart(prefsSnapshot.values[WEEK_START_KEY]),
      // A location reminder counts as a reminder, as the row's bell shows (section 3.2).
      hasLocationReminder: (taskId) => taskId > 0 && readLocationReminderPref(prefsSnapshot.values[locationReminderKey(taskId)]) !== null,
      // Standalone lists (section 25.3): hidden unless included by project, label, or positive rule.
      standaloneProjectIds: standaloneIds,
      // Subprojects and project categories (section 3.2).
      projects,
      inboxProjectId,
      projectCategoryOf: topLevelCategoryLookup(prefsSnapshot.values),
      // Blocked tasks (section 3.10): whether a blocker is still open, by the window's own copy.
      taskDone: doneOf,
    }),
    [me, sharedProjectIds, availabilityState, ledger, proOn, prefsSnapshot.values, standaloneIds, projects, inboxProjectId, doneOf],
  )
}
