import { useCallback, useEffect, useRef } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { confirmDelete } from '@/lib/confirm-bridge'
import { buildCreateExtras } from '@/lib/composer-queue'
import { dateOnlyDue, toLocalDate } from '@/lib/due-dates'
import { describeMutationError } from '@/lib/mutation-errors'
import { isTempTaskId } from '@/lib/pending-cache'
import {
  createPastedTasks,
  pasteConfirmMessage,
  planPastedTask,
  splitPastedLines,
  type PastedTaskPlan,
} from '@/lib/paste-tasks'
import { toast } from '@/stores/toast-store'
import { useAppConfig } from './use-app-config'
import { useLabels } from './use-labels'
import { useParserConfig } from './use-parser-config'
import { useProjects } from './use-projects'
import { useAddLabel, useCreateLabel, useCreateTask } from './use-task-mutations'
import { usePro } from './use-pro'
import { usePeople } from './use-people'
import { useGroups } from './use-groups'
import { currentLedger } from './use-pro-ledger'
import { finishProCapture, groupLabelOf, initiativeOfProject, proPersonLabelId } from '@/lib/pro/capture'
import { useProUiStore } from '@/stores/pro-ui-store'
import { readImport } from '../../shared/pro/import'
import { t } from '../../shared/i18n'

interface UsePasteTasksOptions {
  /** The project of the list; pasting does nothing without one. */
  projectId?: number
  /** Given to a pasted line that names no date (the Today view's day, for one). */
  defaultDueDate?: Date
}

/**
 * Ctrl+V on a task list: one task per non-empty line of the clipboard (D-TL-1). Every line goes
 * through the natural-language parser, like the new-task composer. One line is created at once;
 * several are confirmed first, because pasting a page of text by accident should not create a
 * page of tasks. Returns a stable function so it can sit in a keyboard handler.
 */
export function usePasteTasks({ projectId, defaultDueDate }: UsePasteTasksOptions): () => Promise<void> {
  const parserConfig = useParserConfig()
  const { data: labels = [] } = useLabels()
  const { data: projects } = useProjects()
  const { data: appConfig } = useAppConfig()
  // Failures are reported once, together, below; not one toast per task.
  const createTask = useCreateTask({ silent: true })
  const addLabel = useAddLabel({ silent: true })
  const createLabel = useCreateLabel({ silent: true })
  const queryClient = useQueryClient()
  const promisesOn = usePro().layer('promises')
  const people = usePeople()
  const groupLabelIds = useGroups().labelIds

  // The handler lives in a document listener: read the latest values when it runs.
  const latest = useRef({ projectId, defaultDueDate, parserConfig, labels, projects, appConfig, createTask, addLabel, createLabel, queryClient, promisesOn, people, groupLabelIds })
  useEffect(() => {
    latest.current = { projectId, defaultDueDate, parserConfig, labels, projects, appConfig, createTask, addLabel, createLabel, queryClient, promisesOn, people, groupLabelIds }
  })
  const running = useRef(false)

  return useCallback(async () => {
    const current = latest.current
    if (!current.projectId || running.current) return
    // Held until everything is done, the confirmation included: a second Ctrl+V while the dialog
    // is open must not stack another one.
    running.current = true
    try {
      let text = ''
      try {
        text = await navigator.clipboard.readText()
      } catch {
        return
      }
      // Pro (plan 7.1.9): an import (Copilot's JSON, a Vicu export) opens its review instead of
      // becoming tasks line by line.
      if (current.promisesOn && readImport(text, toLocalDate(new Date())).ok) {
        useProUiStore.getState().open('pro-import', { text })
        return
      }
      const context = {
        projectId: current.projectId,
        projects: (current.projects?.flat ?? []).map((project) => ({ id: project.id, title: project.title })),
        parserConfig: current.parserConfig,
        defaultDueDate: current.defaultDueDate ? dateOnlyDue(toLocalDate(current.defaultDueDate)) : undefined,
        defaultReminder: current.appConfig,
        people: current.promisesOn ? current.people : [],
      }
      const plans = splitPastedLines(text)
        .map((line) => planPastedTask(line, context))
        .filter((plan): plan is PastedTaskPlan => plan !== null)
      if (plans.length === 0) return

      if (plans.length > 1) {
        const ok = await confirmDelete(pasteConfirmMessage(plans.length), {
          force: true,
          confirmLabel: t('composer.pasteCreate', { count: plans.length }),
          destructive: false,
        })
        if (!ok) return
      }

      // Labels created for one line are known to the next.
      const knownLabels = [...current.labels]
      const result = await createPastedTasks(plans, {
        create: async (plan) => {
          const personLabelId = proPersonLabelId(plan.parsed)
          const explicitLabels = personLabelId !== null
            ? knownLabels.filter((label) => label.id === personLabelId)
            : []
          // If the server cannot be reached the create is queued with its labels.
          const extras = buildCreateExtras({
            explicitLabels,
            parsedLabelNames: plan.labelNames,
            knownLabels,
            attachments: [],
            description: '',
          })
          const task = await current.createTask.mutateAsync({ projectId: plan.projectId, task: plan.payload, extras, pattern: plan.parsed?.recurrence?.pattern })
          if (!isTempTaskId(task.id) && personLabelId !== null) {
            const personTitle = explicitLabels[0]?.title.toLowerCase()
            const alreadyInNames = personTitle !== undefined && plan.labelNames.some((n) => n.toLowerCase() === personTitle)
            if (!alreadyInNames) {
              await current.addLabel.mutateAsync({ taskId: task.id, labelId: personLabelId }).catch(() => undefined)
            }
          }
          if (current.parserConfig.pro && plan.parsed) {
            const namedLabelIds = plan.labelNames.flatMap(
              (name) => knownLabels.find((label) => label.title.toLowerCase() === name.toLowerCase())?.id ?? [],
            )
            await finishProCapture(current.queryClient, task, plan.parsed, {
              initiative: initiativeOfProject(currentLedger(current.queryClient), plan.projectId),
              group: groupLabelOf([...explicitLabels.map((label) => label.id), ...namedLabelIds], current.groupLabelIds),
            })
          }
          return task
        },
        isQueued: (task) => isTempTaskId(task.id),
        applyLabels: async (taskId, names) => {
          let failed = false
          for (const name of names) {
            try {
              let label = knownLabels.find((entry) => entry.title.toLowerCase() === name.toLowerCase())
              if (!label) {
                label = await current.createLabel.mutateAsync({ title: name })
                knownLabels.push(label)
              }
              await current.addLabel.mutateAsync({ taskId, labelId: label.id })
            } catch {
              failed = true
            }
          }
          if (failed) throw new Error(t('composer.pasteLabelsFailed'))
        },
      })

      if (result.failed.length > 0) {
        const reason = describeMutationError(result.failed[0].error).message
        toast.error(
          plans.length === 1
            ? t('taskActions.pasteCouldNotCreate', { reason })
            : t('taskActions.pasteCreatedSome', { created: result.created, total: plans.length, reason }),
        )
      } else if (result.labelsFailed > 0) {
        toast.error(t('taskActions.pasteLabelsFailed'))
      }
    } finally {
      running.current = false
    }
  }, [])
}
