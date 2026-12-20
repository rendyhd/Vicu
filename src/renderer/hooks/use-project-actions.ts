import { createContext, useCallback, useContext, useMemo, useRef } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { api } from '@/lib/api'
import { confirmDelete } from '@/lib/confirm-bridge'
import { APP_CONFIG_QUERY_KEY } from '@/hooks/use-app-config'
import { useDeleteProject, useMoveProject, useSetProjectArchived } from '@/hooks/use-task-mutations'
import {
  excludeFromReviewRequest,
  markReviewedRequest,
  restoreReviewRequest,
  setReviewCadenceRequest,
} from '@/hooks/use-review'
import { undoPlacement, TOP_LEVEL, type ProjectPlacement } from '@/lib/project-moves'
import { announce } from '@/stores/announcer-store'
import { toast, UNDO_TOAST_MS } from '@/stores/toast-store'
import type { AppConfig, Project } from '@/lib/vikunja-types'
import { sharedRoutineNamesIn } from '@/hooks/use-routines'
import { projectDeleteQuestion, questionWithNote, sharedRoutineArchiveNote } from '@/lib/routine-sharing'
import { hasVicuMetadataMarker } from '@/lib/metadata-tasks'
import { refreshTasks } from '@/lib/task-refresh'
import { projectDoneFilter, withoutSubtasksOfOpenParents } from '@/lib/project-completed'
import { useSetSyncedPreference } from '@/hooks/use-synced-prefs'
import { useWorkMode } from '@/hooks/use-work-mode'
import { activeProjectTreeIds, standaloneProjectKey } from '../../shared/standalone-projects'
import { workModeClause } from '../../shared/work-scope'
import { t } from '../../shared/i18n'

const MOVE_TOAST_KEY = 'project-move'
const REVIEW_TOAST_KEY = 'project-review'

/** The archive question, the same wherever a project is archived. */
export function archiveMessage(title: string): string {
  return t('projects.actions.archiveQuestion', { title })
}

/** The delete question, the same wherever a project is deleted. */
export function deleteMessage(title: string): string {
  return t('projects.actions.deleteQuestion', { title })
}

/** What a move did, in words: for the toast and for screen readers. */
export function moveDescription(
  title: string,
  placement: ProjectPlacement,
  projects: readonly Pick<Project, 'id' | 'title'>[],
): string {
  if (!placement.parentChanged) return t('projects.actions.moved', { title })
  if (placement.parentId === TOP_LEVEL) return t('projects.actions.movedToTop', { title })
  const parent = projects.find((p) => p.id === placement.parentId)
  return parent ? t('projects.actions.movedInto', { title, parent: parent.title }) : t('projects.actions.moved', { title })
}

function activeProjects(qc: ReturnType<typeof useQueryClient>): Project[] {
  return (qc.getQueryData<Project[]>(['projects']) ?? []).filter((p) => !p.is_archived)
}

/**
 * Everything the project menu can do, shared by the sidebar, the Settings project list and the
 * project page. Confirmations go through the app-wide confirm dialog, so they still work after
 * the menu that asked for them has closed.
 */
export function useProjectActions() {
  const qc = useQueryClient()
  // `mutate` is stable across renders; the hook results themselves are not.
  const { mutate: setArchived } = useSetProjectArchived()
  const { mutate: deleteProject } = useDeleteProject()
  const { mutate: moveProject } = useMoveProject()
  const setSyncedPref = useSetSyncedPreference()
  const work = useWorkMode()

  const { mutate: review } = useMutation({
    meta: { action: t('errors.actions.saveReview') },
    mutationFn: (request: () => Promise<Project | null>) => request(),
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ['projects'] })
    },
  })

  /**
   * Move a project. A move to another parent shows a toast with Undo; `spoken` is what a screen
   * reader hears for a keyboard move ("Moved “Q4 planning” up").
   */
  const move = useCallback(
    (project: Project, placement: ProjectPlacement, spoken?: string) => {
      const before = activeProjects(qc)
      const message = moveDescription(project.title, placement, before)
      moveProject(
        { project, placement },
        {
          onSuccess: () => {
            if (!placement.parentChanged) return
            toast.success(message, {
              key: MOVE_TOAST_KEY,
              durationMs: UNDO_TOAST_MS,
              action: {
                label: t('app.undo'),
                onAction: () => {
                  const now = activeProjects(qc)
                  const current = now.find((p) => p.id === project.id)
                  const back = current ? undoPlacement(before, now, project.id) : null
                  if (current && back) moveProject({ project: current, placement: back })
                },
              },
            })
          },
        },
      )
      announce(spoken ?? message)
    },
    [qc, moveProject],
  )

  const archive = useCallback(
    async (project: Project, returnFocusTo?: HTMLElement | null) => {
      // A shared routine in it becomes read only while it is archived (section 6.9).
      const shared = await sharedRoutineNamesIn(qc, project.id)
      const message = shared.length > 0 ? questionWithNote(archiveMessage(project.title), sharedRoutineArchiveNote()) : archiveMessage(project.title)
      const ok = await confirmDelete(message, {
        force: true,
        confirmLabel: t('projects.actions.archive'),
        destructive: false,
        returnFocusTo,
      })
      if (ok) setArchived({ project, archived: true })
    },
    [qc, setArchived],
  )

  const restore = useCallback(
    (project: Project) => {
      setArchived({ project, archived: false }, { onSuccess: () => announce(t('projects.actions.restored', { title: project.title })) })
    },
    [setArchived],
  )

  const remove = useCallback(
    async (project: Project, returnFocusTo?: HTMLElement | null) => {
      // Deleting the project deletes the shared routines in it, for everyone (section 6.9).
      const question = projectDeleteQuestion(deleteMessage(project.title), await sharedRoutineNamesIn(qc, project.id))
      const ok = await confirmDelete(question.message, { returnFocusTo, force: question.force })
      if (ok) {
        deleteProject(project.id, {
          onSuccess: () => {
            setSyncedPref.mutate({ key: standaloneProjectKey(project.id), value: null })
          },
        })
      }
    },
    [qc, deleteProject, setSyncedPref],
  )

  /**
   * Reopens every completed non-metadata task in `project` and its active descendant sections
   * (contract 12.6 & 25.4), sequentially through the write gate so Vikunja SQLite never locks.
   */
  const uncheckingRef = useRef(false)
  const uncheckAll = useCallback(
    async (project: Project, returnFocusTo?: HTMLElement | null, showAll = false) => {
      if (uncheckingRef.current) return
      uncheckingRef.current = true
      try {
      const allProjects = qc.getQueryData<Project[]>(['projects']) ?? [project]
      const treeIds = activeProjectTreeIds(project.id, allProjects)
      const mode = showAll ? 'all' : work.mode
      const { clause, empty } = workModeClause(work.scope, mode)
      if (empty) {
        toast.info(t('projects.actions.uncheckAllNone'))
        return
      }
      const fetched = await api.fetchTasks({
        filter: projectDoneFilter(treeIds, clause),
        per_page: 1000,
        keep_nested_subtasks: true,
      })
      if (!fetched.success) {
        toast.error(fetched.error)
        return
      }
      const doneTasks = (fetched.data ?? []).filter(
        (task) => task.done && !hasVicuMetadataMarker(task.description),
      )
      const targets = withoutSubtasksOfOpenParents(doneTasks).filter(
        (task) => mode === 'all' || work.passes(task),
      )
      if (targets.length === 0) {
        toast.info(t('projects.actions.uncheckAllNone'))
        return
      }
      const hasSections = targets.some((task) => task.project_id !== project.id)
      const question = hasSections
        ? t('projects.actions.uncheckAllQuestionSections', { count: targets.length, title: project.title })
        : t('projects.actions.uncheckAllQuestion', { count: targets.length, title: project.title })
      const ok = await confirmDelete(question, {
        force: true,
        confirmLabel: t('projects.actions.uncheckAllConfirm'),
        destructive: false,
        returnFocusTo,
      })
      if (!ok) return

      let reopened = 0
      let failed = 0
      for (const task of targets) {
        const res = await api.updateTask(task.id, { done: false })
        if (res.success) reopened++
        else failed++
      }
      refreshTasks(qc, [['tasks'], ['view-tasks'], ['section-tasks']])
      qc.invalidateQueries({ queryKey: ['project-counts'] })
      if (failed > 0) {
        toast.error(t('projects.actions.uncheckAllFailed', { count: failed, title: project.title }))
      } else {
        const message = t('projects.actions.uncheckAllDone', { count: reopened, title: project.title })
        toast.success(message)
        announce(message)
      }
      } finally {
        uncheckingRef.current = false
      }
    },
    [qc, work],
  )

  /** Make a project the Inbox. Saved as a config patch, shown at once. */
  const setInbox = useCallback(
    async (project: Project) => {
      const previous = qc.getQueryData<AppConfig | null>(APP_CONFIG_QUERY_KEY)
      if (previous) qc.setQueryData<AppConfig>(APP_CONFIG_QUERY_KEY, { ...previous, inbox_project_id: project.id })
      try {
        await api.saveConfigPatch({ inbox_project_id: project.id })
        toast.success(t('projects.actions.nowInbox', { title: project.title }))
      } catch (error) {
        if (previous) qc.setQueryData<AppConfig>(APP_CONFIG_QUERY_KEY, previous)
        const reason = error instanceof Error ? error.message : ''
        toast.error(reason ? t('projects.actions.inboxFailedReason', { reason }) : t('projects.actions.inboxFailed'))
      } finally {
        qc.invalidateQueries({ queryKey: APP_CONFIG_QUERY_KEY })
      }
    },
    [qc],
  )

  const markReviewed = useCallback(
    (project: Project) => {
      review(() => markReviewedRequest(project), {
        onSuccess: () =>
          toast.success(t('projects.actions.markedReviewed', { title: project.title }), {
            key: REVIEW_TOAST_KEY,
            durationMs: UNDO_TOAST_MS,
            action: { label: t('app.undo'), onAction: () => review(() => restoreReviewRequest(project)) },
          }),
      })
    },
    [review],
  )

  const setReviewCadence = useCallback(
    (project: Project, cadenceDays: number | null) => {
      review(() => setReviewCadenceRequest(project, cadenceDays))
    },
    [review],
  )

  const setExcludedFromReview = useCallback(
    (project: Project, excluded: boolean) => {
      review(() => excludeFromReviewRequest(project, excluded), {
        onSuccess: () =>
          announce(excluded ? t('projects.actions.excluded', { title: project.title }) : t('projects.actions.included', { title: project.title })),
      })
    },
    [review],
  )

  return useMemo(
    () => ({ move, archive, restore, remove, setInbox, markReviewed, setReviewCadence, setExcludedFromReview, uncheckAll }),
    [move, archive, restore, remove, setInbox, markReviewed, setReviewCadence, setExcludedFromReview, uncheckAll],
  )
}

export type ProjectActions = ReturnType<typeof useProjectActions>

/**
 * The app's one set of project actions, provided by AppShell. A menu closes as soon as something
 * is chosen, so the work (and its Undo toast) has to belong to a component that stays mounted.
 */
export const ProjectActionsContext = createContext<ProjectActions | null>(null)

export function useSharedProjectActions(): ProjectActions {
  const actions = useContext(ProjectActionsContext)
  if (!actions) throw new Error('useSharedProjectActions needs the ProjectActionsContext from AppShell')
  return actions
}
