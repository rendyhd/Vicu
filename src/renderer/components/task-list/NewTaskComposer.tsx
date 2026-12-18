import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { t as translate } from '../../../shared/i18n'
import {
  AlignLeft,
  Bell,
  CalendarDays,
  FileText,
  Flag,
  FolderOpen,
  Loader2,
  Paperclip,
  Send,
  Tags,
  X,
} from 'lucide-react'
import { cn } from '@/lib/cn'
import { useQueryClient } from '@tanstack/react-query'
import { finishProCapture, groupLabelOf, initiativeOfProject, proPersonLabelId, withProFields } from '@/lib/pro/capture'
import { useGroups } from '@/hooks/use-groups'
import { useProUiStore } from '@/stores/pro-ui-store'
import { currentLedger, setRecord, writeLedger } from '@/hooks/use-pro-ledger'
import { confirmDelete } from '@/lib/confirm-bridge'
import { isProEnabled } from '../../../shared/pro/settings'
import { recordValue } from '../../../shared/pro/ledger'
import { readiness, withLogAnyway } from '../../../shared/pro/portfolio'
import { api } from '@/lib/api'
import { NULL_DATE } from '@/lib/constants'
import { joinDescriptionImages, replacePendingTokens, splitDescriptionImages } from '@/lib/image-tokens'
import { getTitlePasteImages, type ClipboardImage } from '@/lib/clipboard-images'
import { parse, type ParseResult } from '@/lib/task-parser'
import { dateOnlyDue, isDateOnly, toLocalDate } from '@/lib/due-dates'
import { composerChips, resolveComposerFields } from '@/lib/composer-fields'
import { formatDateChip } from '@/lib/date-utils'
import type { DateFormat } from '@/lib/date-display'
import { useDateFormat } from '@/hooks/use-date-format'
import { buildCreateExtras, withLabels } from '@/lib/composer-queue'
import { isTempTaskId } from '@/lib/pending-cache'
import { useTaskParser } from '@/hooks/use-task-parser'
import { usePeople } from '@/hooks/use-people'
import { useLocationReminders } from '@/hooks/use-location-reminders'
import { toast } from '@/stores/toast-store'
import { DEFAULT_LOCATION_RADIUS } from '../../../shared/synced-prefs'
import { patternOfTemplate, relativeReminders, templateDueDate, templateDueOf, withSubtaskTitles, type ListedTemplate, type TaskTemplate } from '../../../shared/task-templates'
import { useTaskTemplates } from '@/hooks/use-task-templates'
import { useLabels } from '@/hooks/use-labels'
import { useProjects } from '@/hooks/use-projects'
import { useAppConfig } from '@/hooks/use-app-config'
import { withDefaultReminder } from '../../../shared/default-reminder'
import {
  useAddLabel,
  useCreateLabel,
  useCreateTask,
  useUpdateTask,
  useUploadAttachmentFromPaste,
} from '@/hooks/use-task-mutations'
import type { CreateTaskPayload, Label, Task, TaskReminder } from '@/lib/vikunja-types'
import type { ChipData } from '@/lib/parse-chips'
import type { RecurrenceChange } from '@/lib/recurrence'
import type { RepeatPattern } from '../../../shared/repeat-pattern'
import { TaskInputParser } from '@/components/task-input/TaskInputParser'
import { TaskDescription, toPendingImage, type PendingImage } from './TaskDescription'
import { WhenPopover } from './WhenPopover'
import { PriorityPickerPopover, PRIORITY_OPTIONS } from './PriorityPickerPopover'
import { ProjectPickerPopover } from './ProjectPickerPopover'
import { ReminderPickerPopover } from './ReminderPickerPopover'
import { DraftLabelPickerPopover } from './DraftLabelPickerPopover'
import { TemplatePickerPopover } from './TemplatePickerPopover'

type OpenPicker = 'date' | 'reminder' | 'priority' | 'labels' | 'project' | 'template' | null

interface DraftAttachment {
  id: string
  name: string
  mime: string
  bytes: Uint8Array
  pendingToken?: string
  blobUrl?: string
}

interface PartialFailure {
  taskId: number
  labels: Array<{ id?: number; name: string }>
  attachments: DraftAttachment[]
  descriptionPatch?: string
}

export interface NewTaskComposerProps {
  projectId: number
  defaultDueDate?: Date
  /** Labels a new task starts with (a group's page: its actions carry the group's label). */
  defaultLabelIds?: readonly number[]
  inputRef?: React.Ref<HTMLInputElement>
  onCancel: () => void
  onCreated?: (task: Task) => void
  onBlurOutside?: () => void
  /** Edits this template instead of making a task (section 18.3): the title is taken as typed. */
  template?: ListedTemplate
  onSaveTemplate?: (edited: TaskTemplate) => void
  className?: string
}

/** The date-only due date (local 23:59:59) for the local calendar day of `date`. */
function dateOnlyIso(date: Date): string {
  return dateOnlyDue(toLocalDate(date))
}

/** The date button's label: the weekday date, plus the time when the due date has one. */
function shortDate(value: string, fmt: DateFormat): string {
  if (!value || value === NULL_DATE) return translate('composer.date')
  return formatDateChip(new Date(value), isDateOnly(value), new Date(), fmt)
}

function ActionButton({ active, label, children, onClick, buttonRef, popup, expanded }: {
  active?: boolean
  label: string
  children: React.ReactNode
  onClick: () => void
  /** For buttons that open a picker: the picker sits next to the button and returns focus to it. */
  buttonRef?: React.RefObject<HTMLButtonElement>
  popup?: 'dialog' | 'listbox'
  expanded?: boolean
}) {
  return (
    <button
      ref={buttonRef}
      type="button"
      aria-haspopup={popup}
      aria-expanded={popup ? !!expanded : undefined}
      onClick={onClick}
      className={cn(
        'flex h-7 items-center gap-1 rounded-control px-2 text-[11px] transition-colors hover:bg-[var(--bg-hover)]',
        active ? 'bg-[var(--bg-selected)] text-[var(--accent-blue)]' : 'text-[var(--text-secondary)]',
      )}
      title={label}
    >
      {children}
    </button>
  )
}

export function NewTaskComposer({
  projectId,
  defaultDueDate,
  defaultLabelIds,
  inputRef,
  onCancel,
  onCreated,
  onBlurOutside,
  template,
  onSaveTemplate,
  className,
}: NewTaskComposerProps) {
  const { t } = useTranslation()
  // "Call mom when I get home": a phrase that names a place saved on a phone sets the task's
  // location reminder (contract section 5.3).
  const locations = useLocationReminders()
  const parser = useTaskParser(locations.places)
  // Pro's people, suggested after `$` (contract 5.5); empty while the promises layer is off.
  const people = usePeople()
  // Pro's groups (21.16): a person's promise on a task with a group's label is made to that group.
  const groupLabelIds = useGroups().labelIds
  const dateFormat = useDateFormat()
  const { data: labels = [] } = useLabels()
  const { data: projects } = useProjects()
  const { data: appConfig } = useAppConfig()
  // The composer reports failures inline (and keeps what the user typed), so no global toast.
  const createTask = useCreateTask({ silent: true })
  const queryClient = useQueryClient()
  // Pro (21.6): a person's promise can say it in their words and how you will see it is done.
  const [promiseWords, setPromiseWords] = useState('')
  const [promiseDoneWhen, setPromiseDoneWhen] = useState('')
  const promiseDraft = { words: promiseWords, done_when: promiseDoneWhen }
  const addLabel = useAddLabel({ silent: true })
  const createLabel = useCreateLabel({ silent: true })
  const uploadAttachment = useUploadAttachmentFromPaste({ silent: true })
  const updateTask = useUpdateTask({ silent: true })
  const [description, setDescription] = useState(template?.notes ?? '')
  const [showNotes, setShowNotes] = useState(!!template?.notes)
  // Notes opened by an image pasted in the title leave the focus in the title.
  const [notesTakeFocus, setNotesTakeFocus] = useState(true)
  const openNotes = (takeFocus: boolean) => {
    setNotesTakeFocus(takeFocus)
    setShowNotes(true)
  }
  const templates = useTaskTemplates()
  const templateButtonRef = useRef<HTMLButtonElement>(null)
  const [subtaskTitles, setSubtaskTitles] = useState<string[]>(() => (template?.subtasks ?? []).map((subtask) => subtask.title))
  const [newSubtask, setNewSubtask] = useState('')
  const [openPicker, setOpenPicker] = useState<OpenPicker>(null)
  const dateButtonRef = useRef<HTMLButtonElement>(null)
  const reminderButtonRef = useRef<HTMLButtonElement>(null)
  const priorityButtonRef = useRef<HTMLButtonElement>(null)
  const labelsButtonRef = useRef<HTMLButtonElement>(null)
  const projectButtonRef = useRef<HTMLButtonElement>(null)
  const [explicitDueDate, setExplicitDueDate] = useState<string | null>(() => (template ? templateDueDate(template.due, toLocalDate(new Date())) ?? NULL_DATE : null))
  const [dateTouched, setDateTouched] = useState(!!template)
  const [defaultDateDismissed, setDefaultDateDismissed] = useState(false)
  const [priority, setPriority] = useState<number | null>(template ? template.priority ?? 0 : null)
  const [repeatAfter, setRepeatAfter] = useState(template?.repeat_after ?? 0)
  const [repeatMode, setRepeatMode] = useState(template?.repeat_mode ?? 0)
  const [repeatPattern, setRepeatPattern] = useState<RepeatPattern | null>(() => patternOfTemplate(template))
  const [recurrenceTouched, setRecurrenceTouched] = useState(!!template)
  const [reminders, setReminders] = useState<TaskReminder[]>(() => (template?.reminders ?? []) as TaskReminder[])
  const [selectedLabelIds, setSelectedLabelIds] = useState<number[]>(template?.labels ?? [...(defaultLabelIds ?? [])])
  const [selectedProjectId, setSelectedProjectId] = useState(projectId)
  const [projectTouched, setProjectTouched] = useState(!!template)
  const [attachments, setAttachments] = useState<DraftAttachment[]>([])
  const attachmentsRef = useRef<DraftAttachment[]>([])
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [partialFailure, setPartialFailure] = useState<PartialFailure | null>(null)

  const projectItems = useMemo(() => (projects?.flat ?? []).map((project) => ({ id: project.id, title: project.title })), [projects])
  const labelItems = useMemo(() => labels.map((label) => ({ id: label.id, title: label.title })), [labels])
  // What the text says unless a control was used: the buttons, the chips and the save all read this.
  const parsed = parser.parserConfig.enabled && !template ? parser.parseResult : null
  const resolveWith = (read: ParseResult | null) => resolveComposerFields({
    parsed: read,
    dueTouched: dateTouched,
    dueValue: explicitDueDate,
    contextDue: defaultDueDate ? dateOnlyIso(defaultDueDate) : null,
    contextDueDismissed: defaultDateDismissed,
    priority,
    projectTouched,
    selectedProjectId,
    findProjectId: (title) => projects?.flat.find((project) => project.title.toLowerCase() === title.toLowerCase())?.id,
    recurrenceTouched,
    repeatAfter,
    repeatMode,
    repeatPattern,
  })
  const fields = resolveWith(parsed)
  const effectiveDueDate = fields.dueDate ?? NULL_DATE
  const effectiveRepeatAfter = fields.repeat?.repeat_after ?? 0
  const effectiveRepeatMode = fields.repeat?.repeat_mode ?? 0
  const selectedProjectTitle = projects?.flat.find((project) => project.id === fields.projectId)?.title ?? t('composer.project')
  const priorityLabel = fields.priority > 0 ? t(PRIORITY_OPTIONS.find((option) => option.value === fields.priority)?.label ?? 'task.priority.label') : t('task.priority.label')
  const labelCount = new Set([...selectedLabelIds.map((id) => labels.find((label) => label.id === id)?.title.toLowerCase() ?? String(id)), ...(parsed?.labels ?? []).map((name) => name.toLowerCase())]).size
  useEffect(() => {
    if (!projectTouched) setSelectedProjectId(projectId)
  }, [projectId, projectTouched])
  useEffect(() => {
    if (template) parser.setInputValue(template.title)
    // Filled once, when it opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  useEffect(() => { attachmentsRef.current = attachments }, [attachments])
  useEffect(() => () => {
    attachmentsRef.current.forEach((attachment) => {
      if (attachment.blobUrl) URL.revokeObjectURL(attachment.blobUrl)
    })
  }, [])

  const contextChips = useMemo<ChipData[]>(() => {
    if (!defaultDueDate || fields.dueSource !== 'default') return []
    return [{ type: 'date', label: shortDate(dateOnlyIso(defaultDueDate), dateFormat), key: 'context-date' }]
  }, [defaultDueDate, fields.dueSource, dateFormat])

  const chips = composerChips({
    fields,
    parsed,
    chipLabels: selectedLabelIds.flatMap((id) => labels.find((label) => label.id === id)?.title ?? []),
    projectTitle: selectedProjectTitle,
    fmt: dateFormat,
    text: parser.inputValue,
  })

  // A chip read from the text is dismissed by no longer reading that kind of token; a chip made by a
  // control is undone on its control.
  const dismissChip = (chip: ChipData) => {
    if (chip.source !== 'chip') {
      parser.suppressType(chip.type)
      return
    }
    if (chip.type === 'date') { setDateTouched(true); setExplicitDueDate(NULL_DATE); parser.pinType('date') }
    else if (chip.type === 'priority') { setPriority(0); parser.pinType('priority') }
    else if (chip.type === 'project') { setProjectTouched(false); setSelectedProjectId(projectId) }
    else if (chip.type === 'recurrence') { setRecurrenceTouched(true); setRepeatAfter(0); setRepeatMode(0); setRepeatPattern(null); parser.pinType('recurrence') }
    else if (chip.type === 'label') {
      const id = labels.find((label) => `label-chip-${label.title}` === chip.key)?.id
      if (id !== undefined) setSelectedLabelIds((ids) => ids.filter((x) => x !== id))
    }
  }

  const applyRecurrence = (change: RecurrenceChange) => {
    setRecurrenceTouched(true)
    setRepeatAfter(change.repeat_after)
    setRepeatMode(change.repeat_mode)
    setRepeatPattern(change.pattern)
    parser.pinType('recurrence')
    // Set days put the due date on the first of them. The day a typed "every weekday" gave stays,
    // although its words are no longer read.
    const fromPhrase = fields.dueSource === 'text' && !!parsed?.recurrence && !parsed.tokens.some((token) => token.type === 'date')
    const due = change.due_date ?? (fromPhrase ? fields.dueDate : null)
    if (due) {
      setDateTouched(true)
      setExplicitDueDate(due)
      parser.pinType('date')
    }
  }

  const closeAndReset = () => {
    setPromiseWords('')
    setPromiseDoneWhen('')
    attachments.forEach((attachment) => { if (attachment.blobUrl) URL.revokeObjectURL(attachment.blobUrl) })
    parser.reset()
    setDescription('')
    setShowNotes(false)
    setOpenPicker(null)
    setExplicitDueDate(null)
    setDateTouched(false)
    setDefaultDateDismissed(false)
    setPriority(null)
    setRepeatAfter(0)
    setRepeatMode(0)
    setRepeatPattern(null)
    setRecurrenceTouched(false)
    setReminders([])
    setSelectedLabelIds([...(defaultLabelIds ?? [])])
    setSelectedProjectId(projectId)
    setProjectTouched(false)
    setAttachments([])
    setError(null)
  }

  const resolveLabels = async (names: string[]): Promise<Label[]> => {
    const resolved: Label[] = []
    for (const name of names) {
      const existing = labels.find((label) => label.title.toLowerCase() === name.toLowerCase())
      resolved.push(existing ?? await createLabel.mutateAsync({ title: name }))
    }
    return resolved
  }

  const uploadDrafts = async (taskId: number, drafts: DraftAttachment[], currentDescription: string) => {
    const failed: DraftAttachment[] = []
    const mapping: Record<string, number> = {}
    let descriptionPatch: string | undefined
    for (const draft of drafts) {
      try {
        const result = await uploadAttachment.mutateAsync({
          taskId,
          fileData: draft.bytes,
          fileName: draft.name,
          mimeType: draft.mime,
        })
        if (draft.pendingToken) mapping[draft.pendingToken] = result.attachmentId
        if (draft.blobUrl) URL.revokeObjectURL(draft.blobUrl)
      } catch {
        failed.push(draft)
      }
    }
    if (Object.keys(mapping).length) {
      const patched = replacePendingTokens(currentDescription, mapping)
      if (patched !== currentDescription) {
        try {
          // The base is the notes the task was just created with (description format, "Notes changed in two places").
          await updateTask.mutateAsync({ id: taskId, changes: { description: patched }, baseDescription: currentDescription })
          currentDescription = patched
        } catch {
          // The files already exist remotely, so retain only the description patch for
          // retry instead of re-uploading them and creating duplicate attachments.
          descriptionPatch = patched
        }
      }
    }
    return { failed, description: currentDescription, descriptionPatch }
  }

  const retryPartial = async () => {
    if (!partialFailure || submitting) return
    setSubmitting(true)
    setError(null)
    const failedLabels: PartialFailure['labels'] = []
    const taskResult = await api.fetchTaskById(partialFailure.taskId)
    let currentDescription = taskResult.success ? taskResult.data.description : ''
    let descriptionPatch = partialFailure.descriptionPatch
    if (descriptionPatch) {
      try {
        // No base: the patch was made from the notes the task was created with, which are not kept
        // for the retry, and the read above is not where the patch started.
        await updateTask.mutateAsync({ id: partialFailure.taskId, changes: { description: descriptionPatch } })
        currentDescription = descriptionPatch
        descriptionPatch = undefined
      } catch {
        // Failed attachment markup remains staged and can be retried independently.
      }
    }
    for (const label of partialFailure.labels) {
      try {
        const id = label.id ?? (await resolveLabels([label.name]))[0].id
        await addLabel.mutateAsync({ taskId: partialFailure.taskId, labelId: id })
      } catch { failedLabels.push(label) }
    }
    const uploadResult = await uploadDrafts(
      partialFailure.taskId,
      partialFailure.attachments,
      descriptionPatch ?? currentDescription,
    )
    descriptionPatch = uploadResult.descriptionPatch ?? descriptionPatch
    const next: PartialFailure = {
      taskId: partialFailure.taskId,
      labels: failedLabels,
      attachments: uploadResult.failed,
      ...(descriptionPatch ? { descriptionPatch } : {}),
    }
    setAttachments(uploadResult.failed)
    const stillPartial = next.labels.length > 0 || next.attachments.length > 0 || !!next.descriptionPatch
    setPartialFailure(stillPartial ? next : null)
    if (stillPartial) setError(t('composer.detailsNotSaved'))
    setSubmitting(false)
  }

  const submit = async () => {
    if (submitting || partialFailure) return
    let rawTitle = parser.inputValue.trim()
    if (!rawTitle) {
      closeAndReset()
      onCancel()
      return
    }
    if (template) {
      const due = templateDueOf(fields.dueDate, toLocalDate(new Date()))
      const kept = due ? relativeReminders(reminders) : []
      if (kept.length < reminders.length) toast.info(t('composer.templateReminders'))
      onSaveTemplate?.({
        ...template,
        title: rawTitle,
        notes: description.trim(),
        project_id: fields.projectId,
        labels: selectedLabelIds,
        priority: fields.priority,
        due,
        repeat_after: effectiveRepeatAfter,
        repeat_mode: effectiveRepeatMode,
        repeat_pattern: fields.pattern ?? undefined,
        reminders: kept,
        subtasks: withSubtaskTitles(template.subtasks ?? [], subtaskTitles),
      })
      return
    }
    setSubmitting(true)
    setError(null)
    let createdTask: Task | null = null
    try {
      // With the parser off nothing is extracted except the `!` today shortcut, which has one rule
      // (extractBangToday, applied by parse()) in every entry point.
      let parsed = parser.parserConfig.enabled ? parser.parseResult : parse(rawTitle, parser.parserConfig)
      // `$Lalith` naming nobody yet (21.5): the person is made first; without the server the
      // phrase goes back into the title and nothing else changes.
      let newPersonLabel: Label | null = null
      if (parsed?.person && parsed.person.id === null) {
        const name = parsed.person.name
        const made = await api.ensurePerson(name).catch((err: unknown) => ({ success: false as const, error: err instanceof Error ? err.message : String(err) }))
        if (made.success) {
          newPersonLabel = made.data.label
          parsed = { ...parsed, person: { id: made.data.id, mine: parsed.person.mine } }
          void queryClient.invalidateQueries({ queryKey: ['labels'] })
        } else {
          const withoutPerson = parse(rawTitle, { ...parser.parserConfig, suppressTypes: [...(parser.parserConfig.suppressTypes ?? []), 'person'] }, new Date(), locations.places)
          parsed = { ...parsed, person: null, title: withoutPerson.title }
          toast.info(t('composer.personNotMade', { name, error: made.error }))
        }
      }
      // Who it was promised to (5.5), when that names nobody yet: made a person too; when that fails
      // the name is kept in words (21.6, `to.text`).
      if (parsed?.requester && parsed.requester.id === null) {
        const made = await api.ensurePerson(parsed.requester.name).catch(() => null)
        if (made?.success) {
          parsed = { ...parsed, requester: { id: made.data.id } }
          void queryClient.invalidateQueries({ queryKey: ['labels'] })
        }
      }
      const title = parsed?.title.trim() || (parser.enabled ? rawTitle : '')
      if (!title) throw new Error(t('composer.enterTitle'))

      // The same rules the buttons and chips show: the text, unless a control was used.
      const saved = parser.parserConfig.enabled ? fields : resolveWith(parsed)
      const targetProjectId = saved.projectId
      // Pro (decision 16): capturing into an initiative that is not ready asks first, and counts it.
      if (isProEnabled(appConfig ?? null, 'portfolio')) {
        const ledger = currentLedger(queryClient)
        const initiative = recordValue(ledger.initiatives, targetProjectId)
        const ready = initiative && initiative.status === 'active' ? readiness(initiative) : null
        if (initiative && ready && !ready.ready) {
          const ok = await confirmDelete(t('composer.initiativeNotReady', { done: ready.done, total: ready.total }), {
            force: true,
            confirmLabel: t('composer.logAnyway'),
            destructive: false,
          })
          if (!ok) {
            setSubmitting(false)
            return
          }
          void writeLedger(queryClient, [setRecord('initiatives', targetProjectId, withLogAnyway(initiative))])
        }
      }
      let payload: CreateTaskPayload = { title }
      const draftDescription = description.trim()
      if (draftDescription) payload.description = draftDescription
      if (saved.dueDate) payload.due_date = saved.dueDate
      if (saved.block) Object.assign(payload, saved.block)
      if (saved.priority > 0) payload.priority = saved.priority
      if (reminders.length) payload.reminders = reminders
      if (saved.repeat) Object.assign(payload, saved.repeat)
      // No reminder picked: the default reminder for the due date, as every create path adds it
      // (src/shared/default-reminder.ts). Reminders the user picked are kept as they are.
      payload = withDefaultReminder(payload, appConfig)
      // Pro's phrases (5.5): a start date goes in the create; the rest follows once it has an id.
      payload = withProFields(payload, parsed)

      const labelNames = [...new Set(parsed?.labels ?? [])]
      const personLabelId = proPersonLabelId(parsed)
      const explicitLabels = labels.filter((label) => selectedLabelIds.includes(label.id) || label.id === personLabelId)
      if (newPersonLabel && !explicitLabels.some((label) => label.id === newPersonLabel!.id)) explicitLabels.push(newPersonLabel)
      // If the server cannot be reached the create is queued with its labels and attachments, and
      // the task shows up at once under a temporary id.
      const extras = buildCreateExtras({
        explicitLabels,
        parsedLabelNames: labelNames,
        knownLabels: labels,
        attachments,
        description: draftDescription,
      })
      const task = await createTask.mutateAsync({ projectId: targetProjectId, task: payload, extras, pattern: saved.pattern })
      const namedLabelIds = labelNames.flatMap((name) => labels.find((label) => label.title.toLowerCase() === name.toLowerCase())?.id ?? [])
      void finishProCapture(queryClient, task, parsed, {
        ...promiseDraft,
        initiative: initiativeOfProject(currentLedger(queryClient), targetProjectId),
        group: groupLabelOf([...explicitLabels.map((label) => label.id), ...namedLabelIds], groupLabelIds),
      })
      // `req:` (5.5): the new task opens in triage, next to the portfolio.
      if (parsed?.request) useProUiStore.getState().setTriageTask(task)
      const place = parsed?.place
      if (isTempTaskId(task.id)) {
        // A location reminder is written for a server id only (section 11.7).
        if (place) toast.info(t('composer.savedOfflineNoReminder', { place: place.place.name }))
        closeAndReset()
        onCreated?.(task)
        return
      }
      createdTask = task
      if (place) locations.setReminder(task.id, place.place.id, place.trigger, DEFAULT_LOCATION_RADIUS)
      const failedLabels: PartialFailure['labels'] = []
      // The create answers before the labels are added; the task handed to onCreated carries the
      // ones that were, so a list filtered by label (a custom list, a tag) judges the real task.
      const addedLabels: Label[] = []
      for (const label of explicitLabels) {
        try {
          await addLabel.mutateAsync({ taskId: task.id, labelId: label.id })
          addedLabels.push(label)
        } catch { failedLabels.push({ id: label.id, name: label.title }) }
      }
      for (const name of labelNames.filter((entry) => !explicitLabels.some((label) => label.title.toLowerCase() === entry.toLowerCase()))) {
        let resolvedLabel: Label | undefined
        try {
          resolvedLabel = (await resolveLabels([name]))[0]
          await addLabel.mutateAsync({ taskId: task.id, labelId: resolvedLabel.id })
          addedLabels.push(resolvedLabel)
        } catch { failedLabels.push({ id: resolvedLabel?.id, name }) }
      }
      const labelled = withLabels(task, addedLabels)
      createdTask = labelled
      const uploaded = await uploadDrafts(task.id, attachments, draftDescription)
      const failure: PartialFailure = {
        taskId: task.id,
        labels: failedLabels,
        attachments: uploaded.failed,
        ...(uploaded.descriptionPatch ? { descriptionPatch: uploaded.descriptionPatch } : {}),
      }
      closeAndReset()
      onCreated?.(labelled)
      if (failure.labels.length || failure.attachments.length || failure.descriptionPatch) {
        setAttachments(failure.attachments)
        setPartialFailure(failure)
        setError(t('composer.labelsFailed'))
      }
    } catch (cause) {
      if (createdTask) {
        const failure = { taskId: createdTask.id, labels: [] as PartialFailure['labels'], attachments: [...attachments] }
        closeAndReset()
        setAttachments(failure.attachments)
        setPartialFailure(failure)
        setError(t('composer.detailsFailed'))
        onCreated?.(createdTask)
      } else {
        setError(cause instanceof Error ? cause.message : t('composer.createFailed'))
      }
    } finally {
      setSubmitting(false)
    }
  }

  const refuseTemplateImages = () => toast.info(t('composer.templateNoImages'))

  const stagePendingImage = (image: PendingImage) => {
    if (template) {
      refuseTemplateImages()
      return
    }
    setAttachments((current) => [...current, {
      id: image.uuid,
      name: image.name,
      mime: image.mime,
      bytes: image.bytes,
      pendingToken: image.uuid,
      blobUrl: image.blobUrl,
    }])
  }

  // An image pasted in the title is staged like one pasted in the notes, and the notes open to show it.
  const pasteImagesFromTitle = async (images: ClipboardImage[]) => {
    if (template) {
      refuseTemplateImages()
      return
    }
    const staged: PendingImage[] = []
    for (const image of images) {
      try {
        staged.push(await toPendingImage(image))
      } catch {
        // A clipboard file that cannot be read is left out.
      }
    }
    if (staged.length === 0) return
    for (const image of staged) stagePendingImage(image)
    setDescription((current) => {
      const { text, images: existing } = splitDescriptionImages(current)
      return joinDescriptionImages(text, [...existing, ...staged.map((image) => ({ kind: 'pending' as const, uuid: image.uuid }))])
    })
    if (!showNotes) openNotes(false)
  }

  const stageFiles = async (files: FileList | null) => {
    if (!files) return
    const drafts = await Promise.all([...files].map(async (file): Promise<DraftAttachment> => ({
      id: crypto.randomUUID(),
      name: file.name,
      mime: file.type || 'application/octet-stream',
      bytes: new Uint8Array(await file.arrayBuffer()),
    })))
    setAttachments((current) => [...current, ...drafts])
    if (fileInputRef.current) fileInputRef.current.value = ''
  }

  const removeAttachment = (id: string) => {
    setAttachments((current) => {
      const removed = current.find((attachment) => attachment.id === id)
      if (removed?.blobUrl) URL.revokeObjectURL(removed.blobUrl)
      return current.filter((attachment) => attachment.id !== id)
    })
  }

  return (
    <div
      className={cn('border-b border-[var(--border-color)]', className)}
      onBlur={(event) => {
        if (template || event.currentTarget.contains(event.relatedTarget as Node)) return
        void submit()
        onBlurOutside?.()
      }}
    >
      <div
        className="flex items-start gap-3 px-4 py-2.5"
        onPaste={(event) => {
          const images = getTitlePasteImages(event)
          if (images.length === 0) return
          event.preventDefault()
          void pasteImagesFromTitle(images)
        }}
      >
        <div className="mt-[7px] h-[18px] w-[18px] shrink-0 rounded-full border border-control-ring" />
        <TaskInputParser
          value={parser.inputValue}
          onChange={parser.setInputValue}
          onSubmit={() => { void submit() }}
          onCancel={() => { closeAndReset(); onCancel() }}
          onTab={() => openNotes(true)}
          parseResult={template ? null : parser.parseResult}
          parserConfig={parser.parserConfig}
          onSuppressType={parser.suppressType}
          prefixes={parser.prefixes}
          enabled={!template && parser.enabled}
          projects={projectItems}
          labels={labelItems}
          people={parser.parserConfig.pro ? people : undefined}
          inputRef={inputRef}
          placeholder={t('composer.newTask')}
          showBangTodayHint={!template && !parser.enabled && !!parser.parserConfig.bangToday}
          className="min-w-0 flex-1"
          contextChips={contextChips}
          chips={chips}
          onDismissChip={dismissChip}
          onDismissContextChip={() => setDefaultDateDismissed(true)}
        />
        {parser.inputValue.trim() && !submitting && (
          <kbd aria-hidden className="mt-1 shrink-0 rounded-control border border-[var(--border-color)] px-1.5 py-0.5 font-sans text-caption text-[var(--text-secondary)]">{/* i18n-ignore: key name */}Enter</kbd>
        )}
        <button type="button" onClick={() => { void submit() }} disabled={submitting || !parser.inputValue.trim()} className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-control bg-accent-fill text-on-accent disabled:opacity-40" aria-label={template ? t('composer.saveTemplate') : t('composer.createTask')} title={template ? t('composer.saveTemplateEnter') : t('composer.createTaskEnter')}>
          {submitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
        </button>
      </div>

      {!template && parser.parseResult?.person && (
        <div className="grid gap-1.5 pb-2 pl-[46px] pr-4 sm:grid-cols-2" data-pro-promise-fields>
          <input
            value={promiseWords}
            onChange={(event) => setPromiseWords(event.target.value)}
            placeholder={parser.parseResult.person.mine ? t('composer.whatYouSaid') : t('composer.inTheirWords')}
            aria-label={parser.parseResult.person.mine ? t('composer.whatYouSaid') : t('composer.inTheirWords')}
            className="rounded-control border border-border bg-bg-page px-2 py-1 text-meta text-text"
          />
          <input
            value={promiseDoneWhen}
            onChange={(event) => setPromiseDoneWhen(event.target.value)}
            placeholder={t('composer.doneWhen')}
            aria-label={t('composer.doneWhen')}
            className="rounded-control border border-border bg-bg-page px-2 py-1 text-meta text-text"
          />
        </div>
      )}

      {showNotes && (
        <div className="pb-2 pl-[46px] pr-4">
          <TaskDescription
            value={description}
            onChange={setDescription}
            onStagePending={stagePendingImage}
            onRemovePending={removeAttachment}
            pendingImages={Object.fromEntries(attachments.filter((attachment) => attachment.pendingToken && attachment.blobUrl).map((attachment) => [attachment.id, {
              uuid: attachment.id,
              name: attachment.name,
              mime: attachment.mime,
              bytes: attachment.bytes,
              blobUrl: attachment.blobUrl!,
            }]))}
            placeholder={t('composer.notes')}
            autoFocus={notesTakeFocus}
            onKeyDown={(event) => {
              if (event.key === 'Escape') (inputRef as React.RefObject<HTMLInputElement> | undefined)?.current?.focus()
              if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') { event.preventDefault(); void submit() }
            }}
          />
        </div>
      )}

      {template && (
        <div className="pb-2 pl-[46px] pr-4">
          {subtaskTitles.map((title, index) => (
            <div key={`${title}-${index}`} className="flex items-center gap-2 py-0.5 text-sm text-[var(--text-primary)]">
              <span className="min-w-0 flex-1 truncate">{title}</span>
              <button type="button" onClick={() => setSubtaskTitles((titles) => titles.filter((_, at) => at !== index))} aria-label={t('composer.removeSubtask', { title })} className="rounded-control text-[var(--text-secondary)] hover:text-[var(--text-primary)]"><X className="h-3 w-3" /></button>
            </div>
          ))}
          <input
            value={newSubtask}
            onChange={(event) => setNewSubtask(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== 'Enter') return
              event.preventDefault()
              const title = newSubtask.trim()
              if (title) setSubtaskTitles((titles) => [...titles, title])
              setNewSubtask('')
            }}
            placeholder={t('composer.addSubtask')}
            aria-label={t('composer.addSubtask')}
            className="w-full bg-transparent py-1 text-sm text-[var(--text-primary)] outline-none placeholder:text-[var(--text-secondary)]"
          />
        </div>
      )}

      <div className="flex flex-wrap items-center gap-0.5 pb-2 pl-[46px] pr-4">
        <div className="relative">
          <ActionButton buttonRef={dateButtonRef} popup="dialog" expanded={openPicker === 'date'} active={effectiveDueDate !== NULL_DATE || fields.repeatSource !== null} label={t('composer.dateAndRepeat')} onClick={() => setOpenPicker(openPicker === 'date' ? null : 'date')}>
            <CalendarDays className="h-3.5 w-3.5" /> {shortDate(effectiveDueDate, dateFormat)}
          </ActionButton>
          {openPicker === 'date' && <WhenPopover anchorRef={dateButtonRef} currentDate={effectiveDueDate} onDateChange={(value) => { setDateTouched(true); setExplicitDueDate(value); parser.pinType('date') }} repeatAfter={effectiveRepeatAfter} repeatMode={effectiveRepeatMode} repeatPattern={fields.pattern} onRecurrenceChange={applyRecurrence} onClose={() => setOpenPicker(null)} />}
        </div>
        <div className="relative">
          <ActionButton buttonRef={reminderButtonRef} popup="dialog" expanded={openPicker === 'reminder'} active={reminders.length > 0} label={t('composer.reminder')} onClick={() => setOpenPicker(openPicker === 'reminder' ? null : 'reminder')}>
            <Bell className="h-3.5 w-3.5" /> {reminders.length ? t('composer.reminderCount', { count: reminders.length }) : t('composer.reminder')}
          </ActionButton>
          {openPicker === 'reminder' && <ReminderPickerPopover anchorRef={reminderButtonRef} dueDate={effectiveDueDate} reminders={reminders} onReminderChange={setReminders} onClose={() => setOpenPicker(null)} />}
        </div>
        <div className="relative">
          <ActionButton buttonRef={priorityButtonRef} popup="listbox" expanded={openPicker === 'priority'} active={fields.priority > 0} label={t('task.priority.label')} onClick={() => setOpenPicker(openPicker === 'priority' ? null : 'priority')}>
            <Flag className="h-3.5 w-3.5" /> {priorityLabel}
          </ActionButton>
          {openPicker === 'priority' && <PriorityPickerPopover anchorRef={priorityButtonRef} currentPriority={fields.priority} onPriorityChange={(value) => { setPriority(value); parser.pinType('priority') }} onClose={() => setOpenPicker(null)} />}
        </div>
        <div className="relative">
          <ActionButton buttonRef={labelsButtonRef} popup="dialog" expanded={openPicker === 'labels'} active={labelCount > 0} label={t('composer.labels')} onClick={() => setOpenPicker(openPicker === 'labels' ? null : 'labels')}>
            <Tags className="h-3.5 w-3.5" /> {labelCount ? t('composer.labelCount', { count: labelCount }) : t('composer.labels')}
          </ActionButton>
          {openPicker === 'labels' && <DraftLabelPickerPopover anchorRef={labelsButtonRef} selectedIds={selectedLabelIds} onChange={setSelectedLabelIds} onClose={() => setOpenPicker(null)} />}
        </div>
        <div className="relative">
          <ActionButton buttonRef={projectButtonRef} popup="listbox" expanded={openPicker === 'project'} active={fields.projectSource !== 'default'} label={t('composer.project')} onClick={() => setOpenPicker(openPicker === 'project' ? null : 'project')}>
            <FolderOpen className="h-3.5 w-3.5" /> <span className="max-w-28 truncate">{selectedProjectTitle}</span>
          </ActionButton>
          {openPicker === 'project' && <ProjectPickerPopover anchorRef={projectButtonRef} currentProjectId={fields.projectId} onSelect={(id) => { setSelectedProjectId(id); setProjectTouched(true); parser.pinType('project') }} onClose={() => setOpenPicker(null)} />}
        </div>
        <ActionButton active={showNotes || !!description} label={t('composer.notes')} onClick={() => (showNotes ? setShowNotes(false) : openNotes(true))}>
          <AlignLeft className="h-3.5 w-3.5" /> {t('composer.notes')}
        </ActionButton>
        {!template && (
          <ActionButton active={attachments.length > 0} label={t('composer.attachments')} onClick={() => fileInputRef.current?.click()}>
            <Paperclip className="h-3.5 w-3.5" /> {attachments.length ? t('composer.fileCount', { count: attachments.length }) : t('composer.attach')}
          </ActionButton>
        )}
        <input ref={fileInputRef} type="file" multiple className="hidden" onChange={(event) => { void stageFiles(event.target.files) }} />
        {!template && templates.length > 0 && (
          <div className="relative">
            <ActionButton buttonRef={templateButtonRef} popup="dialog" expanded={openPicker === 'template'} label={t('composer.template')} onClick={() => setOpenPicker(openPicker === 'template' ? null : 'template')}>
              <FileText className="h-3.5 w-3.5" /> {t('composer.template')}
            </ActionButton>
            {openPicker === 'template' && (
              <TemplatePickerPopover
                anchorRef={templateButtonRef}
                fallbackProjectId={fields.projectId}
                onUsed={() => {
                  setOpenPicker(null)
                  if (!parser.inputValue.trim()) { closeAndReset(); onCancel() }
                }}
                onClose={() => setOpenPicker(null)}
              />
            )}
          </div>
        )}
      </div>

      {attachments.length > 0 && (
        <div className="flex flex-wrap gap-1 pb-2 pl-[46px] pr-4">
          {attachments.map((attachment) => (
            <span key={attachment.id} className="flex max-w-48 items-center gap-1 rounded-control bg-[var(--bg-hover)] px-2 py-1 text-caption text-[var(--text-secondary)]">
              <span className="truncate">{attachment.name}</span>
              <button type="button" onClick={() => removeAttachment(attachment.id)} aria-label={t('composer.removeFile', { name: attachment.name })}><X className="h-3 w-3" /></button>
            </span>
          ))}
        </div>
      )}

      {(error || partialFailure) && (
        <div className="flex items-center justify-between gap-2 px-4 pb-2 pl-[46px] text-[11px] text-danger">
          <span>{error}</span>
          {partialFailure && <button type="button" onClick={() => { void retryPartial() }} disabled={submitting} className="rounded-control border border-current px-2 py-1 font-medium">{t('common.retry')}</button>}
        </div>
      )}
    </div>
  )
}
