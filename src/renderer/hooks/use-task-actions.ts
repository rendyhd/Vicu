import { useCallback } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'
import type { TFunction } from 'i18next'
import { api } from '@/lib/api'
import { isWebHost } from '@/lib/capabilities'
import { APP_CONFIG_QUERY_KEY } from '@/hooks/use-app-config'
import { resolveVikunjaFrontendUrl } from '@/hooks/use-vikunja-frontend-url'
import {
  useUpdateTask,
  useAddLabel,
  useCompleteTask,
  useDeleteTask,
} from '@/hooks/use-task-mutations'
import { useSelectionStore } from '@/stores/selection-store'
import { useSettingsNavStore } from '@/stores/settings-nav-store'
import { toast } from '@/stores/toast-store'
import { confirmDelete } from '@/lib/confirm-bridge'
import { copySelectedTitles, isTaskNestedInCurrentList, orderedSelectedTasks } from '@/lib/task-selection'
import { addLocalDays, dueToday, isNoDueDate, nextWeekDay, toLocalDate, type LocalDate } from '@/lib/due-dates'
import { dueOfWhenValue, whenValueOfDue, withDate } from '@/lib/when-logic'
import { moveBy, type MoveStepId } from '../../shared/when-choices'
import { buildTaskLink, normalizeCopyLinkFormat } from '../../shared/task-links'
import { NULL_DATE } from '@/lib/constants'
import type { AppConfig, Task, Label } from '@/lib/vikunja-types'
import { taskDescendants, unfinishedDescendants } from '@/lib/task-hierarchy'

/**
 * Actions for the right-click context menu, applied to one OR many tasks.
 * Each mutation carries only the changed fields plus the cached task it was
 * made against; `useUpdateTask` diffs them into a minimal v2 merge patch and
 * uses the cached task to populate the destination cache optimistically.
 * Bulk operations loop per task, letting each mutation reconcile its caches.
 * The `record*` helpers persist the most recent project/label for one-click reuse.
 */
/** Four whole sentences instead of two counts glued together. */
function completeAllQuestion(t: TFunction, taskCount: number, subtaskCount: number): string {
  if (taskCount === 1) {
    return subtaskCount === 1 ? t('taskActions.completeAllOneOne') : t('taskActions.completeAllOneMany', { subtasks: subtaskCount })
  }
  return subtaskCount === 1
    ? t('taskActions.completeAllManyOne', { tasks: taskCount })
    : t('taskActions.completeAllManyMany', { tasks: taskCount, subtasks: subtaskCount })
}

export function useTaskActions(tasks: Task[], options: { returnFocusTo?: HTMLElement | null } = {}) {
  const { returnFocusTo } = options
  const qc = useQueryClient()
  const navigate = useNavigate()
  const { t } = useTranslation()
  const updateTask = useUpdateTask()
  const addLabel = useAddLabel()
  const completeTask = useCompleteTask()
  const deleteTask = useDeleteTask()
  const clearSelection = useSelectionStore((s) => s.clearSelection)

  const patch = useCallback(
    (changes: Partial<Task>) => {
      tasks.forEach((t) => {
        updateTask.mutate({ id: t.id, changes, original: t })
      })
    },
    [tasks, updateTask]
  )

  const setDueToday = useCallback(() => patch({ due_date: dueToday() }), [patch])

  const setUrgentPriority = useCallback(() => patch({ priority: 4 }), [patch])

  const setDueDateIso = useCallback((iso: string) => patch({ due_date: iso }), [patch])

  /**
   * Postpone to a day (cross-app semantics 23.3): each task gets that day and keeps its own time of
   * day; a date-only or undated task becomes date-only.
   */
  const postponeToDay = useCallback(
    (date: LocalDate) => {
      tasks.forEach((t) => {
        const due = dueOfWhenValue(withDate(whenValueOfDue(t.due_date), date))
        if (due && due !== t.due_date) updateTask.mutate({ id: t.id, changes: { due_date: due }, original: t })
      })
    },
    [tasks, updateTask]
  )

  const postponeTomorrow = useCallback(
    () => postponeToDay(addLocalDays(toLocalDate(new Date()), 1)),
    [postponeToDay]
  )

  /** The Monday in next week, or the day the account's weeks start on (section 2.1). */
  const postponeNextWeek = useCallback(
    () => postponeToDay(nextWeekDay(toLocalDate(new Date()))),
    [postponeToDay]
  )

  /** Move by a step (23.3): each task from its own due date; a task without one is left alone. */
  const moveTasksBy = useCallback(
    (step: MoveStepId) => {
      const today = toLocalDate(new Date())
      tasks.forEach((t) => {
        if (isNoDueDate(t.due_date)) return
        updateTask.mutate({ id: t.id, changes: { due_date: moveBy(t.due_date, step, today) }, original: t })
      })
    },
    [tasks, updateTask]
  )

  const clearDate = useCallback(() => patch({ due_date: NULL_DATE }), [patch])

  const setPriority = useCallback((priority: number) => patch({ priority }), [patch])

  const clearPriority = useCallback(() => patch({ priority: 0 }), [patch])

  const moveToProject = useCallback(
    (projectId: number) => {
      tasks.forEach((t) => {
        if (t.project_id === projectId) return
        updateTask.mutate({ id: t.id, changes: { project_id: projectId }, original: t })
      })
      // Moved tasks leave the current view — drop the now-orphaned selection
      // (parity with drag-to-project).
      clearSelection()
    },
    [tasks, updateTask, clearSelection]
  )

  const applyLabel = useCallback(
    (labelId: number) => {
      tasks.forEach((t) => {
        if (!(t.labels ?? []).some((l) => l.id === labelId)) {
          addLabel.mutate({ taskId: t.id, labelId })
        }
      })
    },
    [tasks, addLabel]
  )

  const completeAll = useCallback(async () => {
    const targets = tasks.filter((task) => !task.done)
    const descendantCount = new Set(
      targets.flatMap((task) => unfinishedDescendants(task).map((child) => child.id)),
    ).size
    if (descendantCount > 0) {
      const ok = await confirmDelete(
        completeAllQuestion(t, targets.length, descendantCount),
        { force: true, confirmLabel: t('taskActions.completeAll'), destructive: false, returnFocusTo },
      )
      if (!ok) return
    }
    targets.forEach((t) => {
      if (!t.done) {
        completeTask.mutate(
          isTaskNestedInCurrentList(t) ? { task: t, suppressTopLevelUndo: true } : t,
        )
      }
    })
    clearSelection()
  }, [tasks, completeTask, clearSelection, returnFocusTo, t])

  const deleteAll = useCallback(async () => {
    if (tasks.length === 0) return
    const structuralTask = tasks.length === 1 && taskDescendants(tasks[0]).length > 0
      ? tasks[0]
      : null
    if (structuralTask) {
      const count = taskDescendants(structuralTask).length
      const deleteChildren = await confirmDelete(
        t('taskActions.deleteWithSubtasks', { count }),
        { force: true, confirmLabel: t('taskActions.deleteAll'), destructive: true, returnFocusTo },
      )
      if (deleteChildren) {
        deleteTask.mutate({ task: structuralTask, deleteSubtasks: true })
        clearSelection()
        return
      }
      const keepChildren = await confirmDelete(
        t('taskActions.keepSubtasksQuestion', { count }),
        { force: true, confirmLabel: t('taskActions.keepSubtasks'), destructive: false, returnFocusTo },
      )
      if (keepChildren) {
        deleteTask.mutate({ task: structuralTask, deleteSubtasks: false })
        clearSelection()
      }
      return
    }
    if (tasks.some((task) => taskDescendants(task).length > 0)) {
      await confirmDelete(
        t('taskActions.selectionHasParent'),
        { force: true, confirmLabel: t('taskActions.close'), destructive: false, returnFocusTo },
      )
      return
    }
    const message =
      tasks.length > 1
        ? t('taskActions.deleteManyQuestion', { count: tasks.length })
        : t('taskActions.deleteOneQuestion')
    const ok = await confirmDelete(message, { returnFocusTo })
    if (!ok) return
    tasks.forEach((t) => deleteTask.mutate({ task: t }))
    clearSelection()
  }, [tasks, deleteTask, clearSelection, returnFocusTo, t])

  const copyAll = useCallback(
    () => copySelectedTitles(qc, new Set(tasks.map((t) => t.id))),
    [qc, tasks]
  )

  const copyLinks = useCallback(async () => {
    const config = qc.getQueryData<AppConfig | null>(APP_CONFIG_QUERY_KEY) ?? (await api.getConfig())
    if (config?.standalone_mode) return
    const format = normalizeCopyLinkFormat(config?.copy_link_format)
    const ordered = orderedSelectedTasks(qc, new Set(tasks.map((task) => task.id)), tasks).filter((task) => task.id > 0)
    if (ordered.length === 0) return

    const vikunjaUrl = format === 'vikunja' ? await resolveVikunjaFrontendUrl(qc, config) : undefined
    const webOrigin = isWebHost() ? window.location.origin : undefined

    const urls: string[] = []
    for (const task of ordered) {
      const built = buildTaskLink(task.id, {
        format,
        vikunjaUrl,
        vicuWebUrl: config?.vicu_web_url,
        webOrigin,
      })
      if (!built.ok) {
        if (built.reason === 'missing_vicu_web_url' || built.reason === 'invalid_vicu_web_url') {
          const message = built.reason === 'missing_vicu_web_url'
            ? t('task.menu.copyLinkMissingWebUrl')
            : t('task.menu.copyLinkInvalidWebUrl')
          toast.error(message, {
            action: {
              label: t('task.menu.openSettings'),
              onAction: () => {
                useSettingsNavStore.getState().setTab('general')
                void navigate({ to: '/settings' })
              },
            },
          })
        } else if (built.reason === 'missing_vikunja_url') {
          toast.error(t('task.menu.copyLinkMissingVikunjaUrl'))
        }
        return
      }
      urls.push(built.url)
    }

    const sep = window.api.platform === 'win32' ? '\r\n' : '\n'
    try {
      await navigator.clipboard.writeText(urls.join(sep))
      toast.success(t('task.menu.linkCopied', { count: urls.length }))
    } catch {
      toast.error(t('task.menu.copyLinkFailed'))
    }
  }, [qc, tasks, navigate, t])

  const recordLastProject = useCallback(
    async (projectId: number) => {
      await api.saveConfigPatch({ last_used_project_id: projectId })
      qc.invalidateQueries({ queryKey: APP_CONFIG_QUERY_KEY })
    },
    [qc]
  )

  const recordLastLabel = useCallback(
    async (label: Label) => {
      await api.saveConfigPatch({ last_used_label_id: label.id })
      qc.invalidateQueries({ queryKey: APP_CONFIG_QUERY_KEY })
    },
    [qc]
  )

  return {
    setDueToday,
    setUrgentPriority,
    setDueDateIso,
    postponeTomorrow,
    postponeNextWeek,
    moveTasksBy,
    clearDate,
    setPriority,
    clearPriority,
    moveToProject,
    applyLabel,
    completeAll,
    deleteAll,
    copyAll,
    copyLinks,
    recordLastProject,
    recordLastLabel,
  }
}
