import { useCallback } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useAppConfig } from './use-app-config'
import { useDateFormat } from './use-date-format'
import { useGroups } from './use-groups'
import { useLabels } from './use-labels'
import { usePeople } from './use-people'
import { usePro } from './use-pro'
import { currentLedger } from './use-pro-ledger'
import { useProjects } from './use-projects'
import { useAddLabel, useCreateLabel, useCreateTask } from './use-task-mutations'
import { getParserConfig } from '@/lib/task-parser'
import { buildCreateExtras } from '@/lib/composer-queue'
import { isTempTaskId } from '@/lib/pending-cache'
import { refreshTasks } from '@/lib/task-refresh'
import { finishProCapture, groupLabelOf, initiativeOfProject, proPersonLabelId } from '@/lib/pro/capture'
import { voiceConfirmation, voiceTaskDraft, type VoiceListDefaults } from '@/lib/voice/voice-task'
import { toast } from '@/stores/toast-store'
import { t } from '../../shared/i18n'
import type { Label } from '@/lib/vikunja-types'

/**
 * Adds a spoken sentence as a task, the way quick add reads it with the list's composer defaults
 * (lib/voice/voice-task.ts), through
 * the same create as the composer: queued with its labels when the server cannot be reached.
 * Says what was added in a toast. Resolves true when a task was made.
 */
export function useAddVoiceTask(): (text: string, list?: VoiceListDefaults | null) => Promise<boolean> {
  const queryClient = useQueryClient()
  const { data: config } = useAppConfig()
  const { data: projects } = useProjects()
  const { data: labels = [] } = useLabels()
  const promisesOn = usePro().layer('promises')
  const people = usePeople()
  const groupLabelIds = useGroups().labelIds
  const dateFormat = useDateFormat()
  // A failed create shows the app's usual error toast.
  const createTask = useCreateTask()
  const addLabel = useAddLabel({ silent: true })
  const createLabel = useCreateLabel({ silent: true })

  return useCallback(async (text: string, list?: VoiceListDefaults | null) => {
    const parserConfig = getParserConfig(config ?? {})
    const draft = voiceTaskDraft(text, {
      parserConfig,
      projects: projects?.flat ?? [],
      inboxProjectId: config?.inbox_project_id ?? 0,
      list,
      defaultReminder: config,
      people: promisesOn ? people : [],
    })
    if (!draft.ok) {
      toast.info(draft.message)
      return false
    }
    const personLabelId = proPersonLabelId(draft.parsed)
    const explicitLabels = personLabelId !== null ? labels.filter((label) => label.id === personLabelId) : []
    const extras = buildCreateExtras({
      explicitLabels,
      parsedLabelNames: draft.labelNames,
      knownLabels: labels,
      attachments: [],
      description: '',
    })
    let task
    try {
      task = await createTask.mutateAsync({ projectId: draft.projectId, task: draft.payload, extras, pattern: draft.parsed?.recurrence?.pattern })
    } catch {
      return false
    }
    if (parserConfig.pro) {
      const namedLabelIds = draft.labelNames.flatMap(
        (name) => labels.find((label) => label.title.toLowerCase() === name.toLowerCase())?.id ?? [],
      )
      await finishProCapture(queryClient, task, draft.parsed, {
        initiative: initiativeOfProject(currentLedger(queryClient), draft.projectId),
        group: groupLabelOf([...explicitLabels.map((label) => label.id), ...namedLabelIds], groupLabelIds),
      })
      if (draft.parsed.flag) refreshTasks(queryClient)
    }
    // Online, the labels go on after the create (a queued create carries them in `extras`).
    if (!isTempTaskId(task.id) && (draft.labelNames.length > 0 || personLabelId !== null)) {
      let failed = 0
      const addedIds = new Set<number>()
      if (personLabelId !== null) {
        try {
          await addLabel.mutateAsync({ taskId: task.id, labelId: personLabelId })
          addedIds.add(personLabelId)
        } catch {
          failed++
        }
      }
      for (const name of draft.labelNames) {
        try {
          const existing: Label | undefined = labels.find((label) => label.title.toLowerCase() === name.toLowerCase())
          if (existing && addedIds.has(existing.id)) continue
          const label = existing ?? await createLabel.mutateAsync({ title: name })
          await addLabel.mutateAsync({ taskId: task.id, labelId: label.id })
          addedIds.add(label.id)
        } catch {
          failed++
        }
      }
      if (failed > 0) toast.error(failed === 1 ? t('voice.messages.labelFailed') : t('voice.messages.labelsFailed'))
    }
    toast.success(voiceConfirmation(draft, new Date(), dateFormat))
    return true
  }, [queryClient, config, projects?.flat, labels, promisesOn, people, groupLabelIds, dateFormat, createTask, addLabel, createLabel])
}
