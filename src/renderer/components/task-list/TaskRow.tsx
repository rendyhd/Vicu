import { assignedWords, commentCountWords } from '@/lib/rule-words'
import { forwardRef, memo, useState, useRef, useEffect, useCallback, useImperativeHandle, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { ListChecks, Bell, Repeat, Paperclip, AlignLeft, ChevronRight, MessageSquare, Flag } from 'lucide-react'
import { BlockedMark } from './BlockedMark'
import type { Editor } from '@tiptap/react'
import { useDndContext, useDraggable, useDroppable } from '@dnd-kit/core'
import { useSortable, defaultAnimateLayoutChanges } from '@dnd-kit/sortable'
import type { AnimateLayoutChanges } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { cn } from '@/lib/cn'
import { useSelectionStore } from '@/stores/selection-store'
import { orderedTaskIds } from '@/lib/task-selection'
import { hasUnsavedNotes, notesAfterServerChange, notesBaseAfterSave, notesBaseAfterServerChange } from '@/lib/notes-sync'
import { isTempTaskId } from '@/lib/pending-cache'
import { useUpdateTask, useCompleteTask, useDeleteTask, useUploadAttachmentFromDrop, useAddLabel, useCreateLabel } from '@/hooks/use-task-mutations'
import { useCompletionHoldEngagement } from '@/hooks/use-completion-hold'
import { useCompletionCollapse } from '@/hooks/use-completion-collapse'
import { useCompletionPlay } from '@/hooks/use-completion-play'
import { useConfirmDelete } from '@/hooks/use-confirm-delete'
import { ConfirmDialog } from '@/components/shared/ConfirmDialog'
import { useQueryClient } from '@tanstack/react-query'
import { dueToday } from '@/lib/due-dates'
import { labelChipStyle } from '@/lib/label-style'
import { normalizeHex } from '@/lib/constants'
import { checklistLabel, rowFieldShown, rowLabels, rowProjectSource } from '@/lib/row-anatomy'
import { useIsDark } from '@/hooks/use-is-dark'
import type { Task, TaskReminder } from '@/lib/vikunja-types'
import { TaskCheckbox } from './TaskCheckbox'
import { FoldedNotes } from '../rich-text/FoldedNotes'
import { TaskCardBar, type CardPopover } from './TaskCardBar'
import { TaskBlockBadge, TaskDoneDay, TaskDueBadge, useDueDateContext } from './TaskDueBadge'
import { blockOf, rowDates } from '../../../shared/time-blocks'
import { dueDateForm, isShortCluster, type RowDateForm } from '../../../shared/row-dates'
import { useClusterPlace } from '@/hooks/use-cluster-place'
import { useRowView } from './RowViewContext'
import { PriorityMark } from '@/components/shared/PriorityMark'
import { SubtaskList } from './SubtaskList'
import { TaskRelationsSection } from './TaskRelations'
import { useOpenTaskRefresh } from '@/hooks/use-open-task-refresh'
import { TaskDescription, type TaskDescriptionImages } from './TaskDescription'
import { getTitlePasteImages, type ClipboardImage } from '@/lib/clipboard-images'
import { TaskContextMenu } from './TaskContextMenu'
import { TaskLinkIcon } from '@/components/TaskLinkIcon'
import { TaskSyncIcon } from '@/components/task-list/TaskSyncIcon'
import { stripNoteLink, stripPageLink, extractNoteLinkHtml, extractPageLinkHtml, hasNotesContent, notesPreview } from '@/lib/note-link'
import { useTaskParser } from '@/hooks/use-task-parser'
import { useLabels } from '@/hooks/use-labels'
import { useProjects } from '@/hooks/use-projects'
import { extractBangToday, type TokenType } from '@/lib/task-parser'
import { applyTitleEditShortcuts } from '@/lib/title-edit-shortcuts'
import { groupLabelOf, initiativeOfProject, proCaptureOperations } from '@/lib/pro/capture'
import { useGroups } from '@/hooks/use-groups'
import { TaskInputParser } from '@/components/task-input/TaskInputParser'
import { useAppConfig } from '@/hooks/use-app-config'
import { useWorkMode } from '@/hooks/use-work-mode'
import { useSubtasks } from '@/hooks/use-subtasks'
import { useHasLocationReminder } from '@/hooks/use-location-reminders'
import { WorkMark, useWorkMark } from './WorkMark'
import { useAvailability, useReasonText } from '@/hooks/use-availability'
import { useOpenBlockers } from '@/hooks/use-task-done'
import { usePromiseOf } from '@/hooks/use-promises'
import { PromiseLine } from '@/components/pro/PromiseLine'
import { usePro } from '@/hooks/use-pro'
import { usePeople, usePersonLabels } from '@/hooks/use-people'
import { PersonMark } from '@/components/pro/PersonMark'
import { VerdictBar, verdictForKey } from '@/components/pro/VerdictBar'
import { canSnooze, isSent, readVerdictSnoozes } from '../../../shared/pro/promises'
import { estimateOf, finalVerdictOf, recordValue } from '../../../shared/pro/ledger'
import { currentLedger, useProLedger, writeLedger } from '@/hooks/use-pro-ledger'
import { formatLength } from '@/lib/planner-timeline'
import { useDateFormat } from '@/hooks/use-date-format'
import { writeRepeatPattern } from '@/hooks/use-synced-prefs'
import type { RecurrenceChange } from '@/lib/recurrence'
import { formatWeekdayDate } from '../../../shared/date-display'
import { startDateOf } from '../../../shared/pro/start-dates'
import {
  parentTitle,
  subtaskProgress,
  taskDescendants,
} from '@/lib/task-hierarchy'
import { confirmTaskCompletion } from '@/lib/task-completion'
import { orderPeople } from '@/lib/collaboration'
import { useCollabMe, useProjectAccess } from '@/hooks/use-project-access'
import { useUIStore } from '@/stores/ui-store'
import { useCommentsPaneStore } from '@/stores/comments-pane-store'
import { AvatarStack } from '@/components/shared/Avatar'


interface TaskRowProps {
  task: Task
  /** In a list that reorders (see `inSortableList`): this row takes part. */
  sortable?: boolean
  /** The row is inside a `SortableContext`, whichever way `sortable` goes for this task right now. */
  inSortableList?: boolean
  nestedDepth?: number
  parentProjectId?: number
  /**
   * A nested row: the task it is drawn under. Dragging the row out from under it into the list
   * takes it out of that parent (cross-app semantics 24.6).
   */
  parentTask?: Pick<Task, 'id' | 'title'>
  /**
   * Set by a flat list (such as a project's Completed list) when a row belongs to a different
   * section/project without a group header: the project goes on the row's meta line, unless the
   * view is that project (`RowViewContext`).
   */
  projectMeta?: { title: string; color?: string }
}

/** `projectMeta` is a new object on every render of a group, so compare it by value to keep memo useful. */
function sameRowProps(a: TaskRowProps, b: TaskRowProps): boolean {
  return (
    a.task === b.task &&
    a.sortable === b.sortable &&
    a.inSortableList === b.inSortableList &&
    a.nestedDepth === b.nestedDepth &&
    a.parentProjectId === b.parentProjectId &&
    a.parentTask?.id === b.parentTask?.id &&
    a.parentTask?.title === b.parentTask?.title &&
    a.projectMeta?.title === b.projectMeta?.title &&
    a.projectMeta?.color === b.projectMeta?.color
  )
}

// dnd-kit's own layout animation is on again (card 4.8). It used to be off after a drop because the
// rows were drawn in their old order for a frame before the list reordered, which looked like a
// bump; the drop now renders the new order first (AppShell, commitSync), so the dragged row's
// layout animation starts from where it was and ends in its slot, hidden under the drag overlay.
const sortableAnimateLayoutChanges: AnimateLayoutChanges = defaultAnimateLayoutChanges

/**
 * What a row takes from drag and drop, whichever hook provided it. The hooks' `attributes` (role
 * "button", tabindex, aria-pressed) are left out on purpose: they made a row a button that holds
 * buttons, and no keyboard sensor is registered, so they only added noise. Only the pointer starts a drag.
 */
interface DragBehavior {
  listeners: ReturnType<typeof useDraggable>['listeners']
  setNodeRef: (node: HTMLElement | null) => void
  isDragging: boolean
  style: React.CSSProperties
}

const NO_STYLE: React.CSSProperties = {}

/** How far a title wraps on a Comfortable row (design system 4); on a Compact row it is one line. */
const COMFORTABLE_TITLE_LINES = 3

// A row registers with the drag context once (D-REN-5): `useSortable` (a draggable and a droppable in
// one) where the list reorders, `useDraggable` everywhere else. A row used to call both hooks on one
// id and keep the unused one disabled, which registered every row twice.
//
// In a list whose order sorts every row (Priority, Title ...) a row stays the sortable kind with its
// droppable off: it still drags out to a project or a day, and nothing reorders around it. Which rows
// take which in "Due date, then manual" is decided while dragging (lib/task-drop-targets.ts).
// `sortable` in the data replaces the library's own object of that name, which
// AppShell would read as a row that reorders.
function useSortableRow(task: Task, sortable: boolean): DragBehavior {
  const sortableHook = useSortable({
    id: `task-${task.id}`,
    data: { type: 'task', task, sortable },
    disabled: { draggable: false, droppable: !sortable },
    animateLayoutChanges: sortableAnimateLayoutChanges,
  })
  return {
    listeners: sortableHook.listeners,
    setNodeRef: sortableHook.setNodeRef,
    isDragging: sortableHook.isDragging,
    style: sortable
      ? {
          transform: CSS.Transform.toString(sortableHook.transform),
          transition: sortableHook.transition,
        }
      : NO_STYLE,
  }
}

function useDraggableRow(task: Task, parentTask?: Pick<Task, 'id' | 'title'>): DragBehavior {
  const draggable = useDraggable({
    id: `task-${task.id}`,
    data: { type: 'task', task, parentTaskId: parentTask?.id, parentTitle: parentTask?.title },
  })
  return {
    listeners: draggable.listeners,
    setNodeRef: draggable.setNodeRef,
    isDragging: draggable.isDragging,
    style: NO_STYLE,
  }
}

// Dropping a dragged task on the middle of a row makes it that row's subtask (cross-app semantics
// 24.6); the top and bottom quarter still reorder. The target exists only while another task is
// being dragged, so a list registers no extra droppables the rest of the time.
function NestTarget({ task }: { task: Task }) {
  const { active } = useDndContext()
  const selected = useSelectionStore((s) => s.selectedTaskIds)
  const data = active?.data.current as { type?: string; task?: Task } | undefined
  if (data?.type !== 'task' || !data.task || task.done || task.id <= 0) return null
  // Not the dragged row, nor another row of a dragged selection.
  if (data.task.id === task.id || (selected.has(data.task.id) && selected.has(task.id))) return null
  return <NestBand task={task} />
}

function NestBand({ task }: { task: Task }) {
  const { setNodeRef, isOver } = useDroppable({ id: `nest-${task.id}`, data: { type: 'task-nest', task } })
  return (
    <>
      <div ref={setNodeRef} aria-hidden="true" data-nest-target={task.id} className="pointer-events-none absolute inset-x-0 bottom-1/4 top-1/4" />
      {isOver && <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-accent-blue/8 ring-2 ring-inset ring-accent-blue" />}
    </>
  )
}

interface TaskTitleEditorHandle {
  save: () => boolean
  /** The title holds text that is not saved yet. */
  isDirty: () => boolean
}

interface TaskTitleEditorProps {
  task: Task
  onSave: (changes: Partial<Task>) => void
  onSubmit: () => void
  onCancel: () => void
  /** An image pasted in the title goes to the notes. */
  onPasteImages: (images: ClipboardImage[]) => void
}

const NO_TITLE_PLACES: readonly [] = []
const TITLE_EDITOR_PARSER_OPTIONS: { suppressTypes: readonly TokenType[]; newPeople: boolean } = {
  suppressTypes: ['request'],
  newPeople: false,
}

const TaskTitleEditor = forwardRef<TaskTitleEditorHandle, TaskTitleEditorProps>(
  function TaskTitleEditor({ task, onSave, onSubmit, onCancel, onPasteImages }, ref) {
    const { t } = useTranslation()
    const queryClient = useQueryClient()
    const addLabel = useAddLabel()
    const createLabel = useCreateLabel()
    const parser = useTaskParser(NO_TITLE_PLACES, TITLE_EDITOR_PARSER_OPTIONS)
    const promisesOn = usePro().layer('promises')
    const people = usePeople()
    const groupLabelIds = useGroups().labelIds
    const { data: allLabels } = useLabels()
    const { data: projectData } = useProjects()
    const projectItems = useMemo(
      () => (projectData?.flat ?? []).map((project) => ({ id: project.id, title: project.title })),
      [projectData],
    )
    const labelItems = useMemo(
      () => (allLabels ?? []).map((label) => ({ id: label.id, title: label.title })),
      [allLabels],
    )
    const [title, setTitle] = useState(task.title)
    const [isDirty, setIsDirty] = useState(false)
    const inputRef = useRef<HTMLTextAreaElement>(null)
    const dirtyRef = useRef(false)

    useEffect(() => {
      setTitle(task.title)
      parser.setInputValue(task.title)
      dirtyRef.current = false
      setIsDirty(false)
    }, [task.title, parser.setInputValue])

    useEffect(() => {
      inputRef.current?.focus()
      const selection = useSelectionStore.getState()
      if (selection.selectTitleTaskId === task.id) {
        inputRef.current?.select()
        selection.selectTitleOf(null)
      }
    }, [])

    useEffect(() => {
      const input = inputRef.current
      if (!input) return
      input.style.height = 'auto'
      input.style.height = `${input.scrollHeight}px`
    }, [title])

    const save = useCallback(() => {
      if (!dirtyRef.current) return false

      let changes: Partial<Task> = {}
      let nextTitle = title.trim()
      let parsedLabels: string[] = []
      let personLabelId: number | null = null
      let proParsed = null

      if (parser.parserConfig.enabled && parser.parseResult) {
        const applied = applyTitleEditShortcuts({
          task,
          parsed: parser.parseResult,
          projects: projectData?.flat ?? [],
          pro: parser.parserConfig.pro === true,
        })
        if (!applied) return false
        nextTitle = applied.title
        changes = applied.changes
        parsedLabels = applied.labelNames
        personLabelId = applied.personLabelId
        if (applied.pattern !== undefined) void writeRepeatPattern(queryClient, task.id, applied.pattern)
        if (parser.parserConfig.pro === true) proParsed = parser.parseResult
      } else if (parser.parserConfig.bangToday) {
        const bang = extractBangToday(nextTitle)
        if (bang.dueDate) {
          nextTitle = bang.title.trim()
          changes.due_date = dueToday()
        }
      }

      // Never replace a valid task title with an input made entirely of tokens.
      if (!nextTitle) return false

      if (nextTitle !== task.title) changes.title = nextTitle
      setTitle(nextTitle)
      parser.setInputValue(nextTitle)
      dirtyRef.current = false
      setIsDirty(false)

      onSave(changes)

      const existingLabelIds = new Set((task.labels ?? []).map((label) => label.id))
      const existingLabels = new Set(
        (task.labels ?? []).map((label) => label.title.toLowerCase()),
      )
      if (personLabelId !== null && !existingLabelIds.has(personLabelId)) {
        addLabel.mutate({ taskId: task.id, labelId: personLabelId })
      }
      if (parsedLabels.length > 0) {
        for (const labelName of new Set(parsedLabels)) {
          if (existingLabels.has(labelName.toLowerCase())) continue
          const label = allLabels?.find(
            (candidate) => candidate.title.toLowerCase() === labelName.toLowerCase(),
          )
          if (label) {
            if (label.id === personLabelId) continue
            addLabel.mutate({ taskId: task.id, labelId: label.id })
          } else {
            createLabel.mutate(
              { title: labelName },
              {
                onSuccess: (newLabel) => {
                  addLabel.mutate({ taskId: task.id, labelId: newLabel.id })
                },
              },
            )
          }
        }
      }
      if (proParsed) {
        const targetProjectId = changes.project_id ?? task.project_id
        const namedLabelIds = parsedLabels.flatMap(
          (name) => allLabels?.find((candidate) => candidate.title.toLowerCase() === name.toLowerCase())?.id ?? [],
        )
        const allTaskLabelIds = [
          ...existingLabelIds,
          ...(personLabelId !== null ? [personLabelId] : []),
          ...namedLabelIds,
        ]
        const ledgerNow = currentLedger(queryClient)
        const operations = proCaptureOperations(proParsed, task.id, {
          initiative: initiativeOfProject(ledgerNow, targetProjectId),
          group: groupLabelOf(allTaskLabelIds, groupLabelIds),
          existing: recordValue(ledgerNow.promises, task.id),
        })
        if (operations.length > 0) void writeLedger(queryClient, operations)
      }
      return true
    }, [
      title,
      task,
      onSave,
      queryClient,
      parser.parserConfig,
      parser.parseResult,
      parser.setInputValue,
      projectData,
      allLabels,
      groupLabelIds,
      addLabel,
      createLabel,
    ])

    useImperativeHandle(ref, () => ({ save, isDirty: () => dirtyRef.current }), [save])

    return (
      <div
        className="min-w-0 flex-1"
        onBlur={(e) => {
          if (e.currentTarget.contains(e.relatedTarget as Node)) return
          save()
        }}
        onPaste={(e) => {
          const images = getTitlePasteImages(e)
          if (images.length === 0) return
          e.preventDefault()
          onPasteImages(images)
        }}
      >
        <TaskInputParser
          value={title}
          onChange={(value) => {
            setTitle(value)
            parser.setInputValue(value)
            dirtyRef.current = true
            setIsDirty(true)
          }}
          onSubmit={() => {
            save()
            onSubmit()
          }}
          onCancel={() => {
            save()
            onCancel()
          }}
          parseResult={isDirty ? parser.parseResult : null}
          parserConfig={parser.parserConfig}
          onSuppressType={parser.suppressType}
          prefixes={parser.prefixes}
          enabled={parser.enabled && isDirty}
          projects={projectItems}
          labels={labelItems}
          people={promisesOn ? people : undefined}
          inputRef={inputRef}
          placeholder={t('task.row.titlePlaceholder')}
          showBangTodayHint={isDirty && !parser.enabled && !!parser.parserConfig.bangToday}
          inputClassName="font-medium leading-snug"
          multiline
        />
      </div>
    )
  },
)

/** The project on a row's meta line: its colour dot and name. */
function RowProject({ title, color }: { title: string; color?: string }) {
  return (
    <span className="flex min-w-0 shrink items-center gap-1">
      <span
        aria-hidden="true"
        className="h-1.5 w-1.5 shrink-0 rounded-full"
        style={{ backgroundColor: normalizeHex(color) ?? 'var(--text-tertiary)' }}
      />
      <span className="truncate">{title}</span>
    </span>
  )
}

/** The project of a row in a list that mixes projects without headers (Search, custom lists). */
/** A list's `row_fields` asked for the start date (21.3); a block is its own start and shows already. */
function RowStart({ task }: { task: Task }) {
  const { t } = useTranslation()
  const fmt = useDateFormat()
  const start = startDateOf(task)
  if (!start) return null
  return <span className="shrink-0" data-row-start>{t('task.row.starts', { date: formatWeekdayDate(start, new Date(), fmt) })}</span>
}

/** A list's `row_fields` asked for the estimate (21.7). */
function RowEstimate({ taskId }: { taskId: number }) {
  const { ledger } = useProLedger()
  const minutes = estimateOf(ledger, taskId)
  if (minutes === null) return null
  return <span className="shrink-0" data-row-estimate>{formatLength(minutes)}</span>
}

function RowProjectLookup({ projectId }: { projectId: number }) {
  const { data } = useProjects()
  const project = data?.flat.find((candidate) => candidate.id === projectId)
  return project ? <RowProject title={project.title} color={project.hex_color} /> : null
}

function TaskRowInner({
  task,
  nestedDepth = 0,
  parentProjectId,
  projectMeta,
  drag,
  reorderable = false,
}: Omit<TaskRowProps, 'sortable'> & { drag: DragBehavior; reorderable?: boolean }) {
  const { t } = useTranslation()
  // Per-field subscriptions: each row re-renders only when *its own* derived
  // state flips, not on every focus/selection change anywhere in the list.
  const isExpanded = useSelectionStore((s) => s.expandedTaskId === task.id)
  const hasPlaceReminder = useHasLocationReminder(task.id)
  const block = useMemo(() => blockOf(task), [task.start_date, task.end_date])
  // Pro's availability (cross-app semantics 21.2, design system 9): off, all of this is null.
  const pro = useAvailability()
  const reasonText = useReasonText()
  const availability = pro.on && !task.done ? pro.of(task) : null
  const unavailableReason = availability && !availability.available ? reasonText(task, availability) : null
  const isNext = availability?.next === true
  const flagged = pro.on && task.is_favorite === true
  // Pro's promises (21.6, design system 9): a promise of theirs shows the person instead of a checkbox.
  const promise = usePromiseOf()(task)
  const personLabels = usePersonLabels()
  const [verdictOpen, setVerdictOpen] = useState(false)
  // A digit pressed on the row: the verdict bar opens and acts on it (it holds the actions).
  const [verdictKey, setVerdictKey] = useState<string | null>(null)
  const promisePerson = promise?.person != null ? personLabels.get(promise.person) : undefined
  const promiseName = promisePerson?.title ?? t('task.row.someone')
  const theirs = promise?.dir === 'theirs' && !finalVerdictOf(promise)
  const mine = promise?.dir === 'mine' && !finalVerdictOf(promise)
  const isFocused = useSelectionStore((s) => s.focusedTaskId === task.id)
  const isSelected = useSelectionStore((s) => s.selectedTaskIds.has(task.id))
  // This task, or a subtask of it, was asked to be shown (Quick find, a clicked reminder): open it
  // once the row is on screen on the target route (lib/open-task.ts).
  const isOpenRequested = useSelectionStore(
    (s) =>
      s.openRequest !== null &&
      (s.openRequest.targetPathname == null || s.currentPathname === null || s.openRequest.targetPathname === s.currentPathname) &&
      (s.openRequest.id === task.id || s.openRequest.ancestors.includes(task.id)),
  )
  const scrollToMe = useSelectionStore((s) => s.scrollToTaskId === task.id)
  // A subtask opened from this task's card is shown as a row of its own under this one.
  const hasOpenedSubtask = useSelectionStore((s) => s.openedSubtasks.some((entry) => entry.parentId === task.id))
  const toggleExpandedTask = useSelectionStore((s) => s.toggleExpandedTask)
  const setFocusedTask = useSelectionStore((s) => s.setFocusedTask)
  const setExpandedTask = useSelectionStore((s) => s.setExpandedTask)
  const collapseAll = useSelectionStore((s) => s.collapseAll)
  const toggleSelected = useSelectionStore((s) => s.toggleSelected)
  const selectOnly = useSelectionStore((s) => s.selectOnly)
  const setSelectedRange = useSelectionStore((s) => s.setSelectedRange)
  const clearSelection = useSelectionStore((s) => s.clearSelection)
  const queryClient = useQueryClient()
  const updateTask = useUpdateTask()
  const completeTask = useCompleteTask()
  const deleteTask = useDeleteTask()
  const { confirmDelete, dialogProps } = useConfirmDelete()
  const uploadFromDrop = useUploadAttachmentFromDrop()
  const { data: appConfig } = useAppConfig()
  const rowView = useRowView()
  // Pointer and keyboard focus on the row keep a completed row in its list (the completion hold).
  const holdEngagement = useCompletionHoldEngagement(task.id)

  const { listeners, setNodeRef, isDragging, style } = drag
  // When the hold ends the row fades and its height closes before it leaves the list.
  const rowElement = useRef<HTMLElement | null>(null)
  const setRowElement = useCallback(
    (node: HTMLElement | null) => {
      setNodeRef(node)
      rowElement.current = node
    },
    [setNodeRef]
  )
  useCompletionCollapse(task.id, rowElement)
  const strikePlay = useCompletionPlay(task.done)
  const isDark = useIsDark()
  // The comment count is on every task; assignees and the unread mark only on a shared project
  // (cross-app semantics 9.1, design system section 4).
  const access = useProjectAccess(task.project_id)
  const me = useCollabMe()
  const commentsPaneOpen = useUIStore((s) => s.commentsPaneOpen)
  const commentCount = task.comment_count ?? 0
  const unread = access.shared && !!task.is_unread
  const assignees = useMemo(
    () => (access.shared ? orderPeople(task.assignees ?? [], me?.id) : []),
    [access.shared, task.assignees, me?.id],
  )
  // The open card tells the comments pane which task to follow, with the row's live data.
  useEffect(() => {
    if (isExpanded) useCommentsPaneStore.getState().showCardTask(task)
  }, [isExpanded, task])
  useEffect(() => {
    if (!isExpanded) return
    return () => useCommentsPaneStore.getState().clearCardTask(task.id)
  }, [isExpanded, task.id])
  const cardCollab = useMemo(
    () => ({
      access,
      me,
      commentsOpen: commentsPaneOpen,
      onToggleComments: () => useUIStore.getState().toggleCommentsPane(),
    }),
    [access, me, commentsPaneOpen],
  )

  const [editDescription, setEditDescription] = useState(stripPageLink(stripNoteLink(task.description)))
  const [isDragOver, setIsDragOver] = useState(false)
  const [dropError, setDropError] = useState<string | null>(null)
  const noteLinkHtml = extractNoteLinkHtml(task.description) + extractPageLinkHtml(task.description)
  const directSubtasks = task.related_tasks?.subtask ?? []
  const progress = subtaskProgress(task)
  const subtaskCount = progress.total
  const canExpandSubtasks = appConfig?.subtask_display === 'expandable' && directSubtasks.length > 0
  const [subtasksExpanded, setSubtasksExpanded] = useState(false)
  const [structuralDeleteOpen, setStructuralDeleteOpen] = useState(false)
  const [activePopover, setActivePopover] = useState<CardPopover>(null)
  // The toolbar buttons that open the pickers: each picker sits next to its button and gives
  // focus back to it when it closes.
  const headerAttachmentButtonRef = useRef<HTMLButtonElement>(null)
  const attachmentInvokers = useMemo(() => [headerAttachmentButtonRef], [])
  useEffect(() => {
    if (isOpenRequested) useSelectionStore.getState().openRequestedTask(task.id)
  }, [isOpenRequested, task.id])
  // A card a request opened is brought into view once: a subtask opened under its parent, or a row
  // far down the Logbook, is not where the list's own keyboard scrolling looks.
  useEffect(() => {
    if (!scrollToMe || !isExpanded) return
    const frame = requestAnimationFrame(() => {
      document.querySelector(`[data-task-card][data-task-id="${task.id}"]`)?.scrollIntoView({ block: 'nearest' })
      useSelectionStore.getState().clearScrollTo(task.id)
    })
    return () => cancelAnimationFrame(frame)
  }, [scrollToMe, isExpanded, task.id])
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number } | null>(null)
  const titleEditorRef = useRef<TaskTitleEditorHandle>(null)
  const descEditorRef = useRef<Editor | null>(null)
  const descBaselineRef = useRef<string | null>(null)
  const descImagesRef = useRef<TaskDescriptionImages | null>(null)
  // Cross-app semantics 19.5: the open card is read again every 15 seconds, unless one of its fields
  // holds unsaved text or a subtask is being dragged.
  const subtaskBusyRef = useRef(false)
  // Images pasted in the title land in the notes after their upload; the notes are saved then,
  // because the title's own save only sends the notes when the title changed too.
  const [saveNotesAfterPaste, setSaveNotesAfterPaste] = useState(0)

  // Flash red border briefly when drag-drop upload fails, show error message
  useEffect(() => {
    if (uploadFromDrop.isError) {
      setDropError(uploadFromDrop.error?.message || t('task.row.uploadFailed'))
      const timer = setTimeout(() => setDropError(null), 4000)
      return () => clearTimeout(timer)
    }
  }, [uploadFromDrop.isError, uploadFromDrop.failureCount, uploadFromDrop.error])

  // Newer notes in the cache reach the editor only while it holds no unsaved text; unsaved text
  // and its baseline stay, so the next save still goes out (notes-sync.ts, review C-5).
  const editDescriptionRef = useRef(editDescription)
  editDescriptionRef.current = editDescription
  // The base of a notes save: the raw description the editor's text was loaded from, kept while the
  // editor holds unsaved text, then what the server answered (notes-sync.ts; description format,
  // "Notes changed in two places").
  const descBaseRef = useRef<string>(task.description ?? '')
  const rawDescriptionRef = useRef<string>(task.description ?? '')
  rawDescriptionRef.current = task.description ?? ''
  useEffect(() => {
    const state = { edit: editDescriptionRef.current, baseline: descBaselineRef.current }
    descBaseRef.current = notesBaseAfterServerChange(state, descBaseRef.current, task.description ?? '')
    const next = notesAfterServerChange(state, stripPageLink(stripNoteLink(task.description)))
    descBaselineRef.current = next.baseline
    setEditDescription(next.edit)
  }, [task.description])
  // A closed card has no editor: its baseline is set again by the editor's onReady when it opens,
  // and until then newer notes are always taken.
  useEffect(() => {
    if (!isExpanded) descBaselineRef.current = null
  }, [isExpanded])
  useOpenTaskRefresh(task.id, isExpanded, () =>
    subtaskBusyRef.current
    || titleEditorRef.current?.isDirty() === true
    || hasUnsavedNotes({ edit: editDescriptionRef.current, baseline: descBaselineRef.current }))

  const saveTaskChanges = useCallback((titleChanges: Partial<Task> = {}) => {
    const changes: Partial<Task> = { ...titleChanges }
    // Only diff against the TipTap-normalized baseline, not the raw server value —
    // opening a task shouldn't trigger a save just because TipTap re-serializes whitespace.
    const baseline = descBaselineRef.current
    const descChanged = baseline !== null && editDescription !== baseline
    let saved: string | null = null
    if (descChanged) {
      const fullDescription = noteLinkHtml
        ? (editDescription ? editDescription + noteLinkHtml : noteLinkHtml)
        : editDescription
      changes.description = fullDescription
      descBaselineRef.current = editDescription
      saved = fullDescription
    }
    if (Object.keys(changes).length > 0) {
      if (saved === null) {
        updateTask.mutate({ id: task.id, changes, original: task })
        return
      }
      const sent = saved
      updateTask.mutate(
        // The base the editor kept: if the server's notes changed since, main keeps both versions.
        { id: task.id, changes, original: task, baseDescription: descBaseRef.current },
        {
          onSuccess: (answer) => {
            const answered = answer && typeof answer.description === 'string' && !isTempTaskId(answer.id) ? answer.description : null
            const unsaved = hasUnsavedNotes({ edit: editDescriptionRef.current, baseline: descBaselineRef.current })
            descBaseRef.current = notesBaseAfterSave(answered, sent, unsaved)
          },
        },
      )
    }
  }, [editDescription, noteLinkHtml, task, updateTask])

  const handleSave = useCallback(() => {
    if (!titleEditorRef.current?.save()) {
      saveTaskChanges()
    }
  }, [saveTaskChanges])

  const pasteImagesFromTitle = useCallback((images: ClipboardImage[]) => {
    const notes = descImagesRef.current
    if (!notes) return
    void notes.addImages(images).then(() => setSaveNotesAfterPaste((n) => n + 1))
  }, [])
  // Runs after the render that holds the new notes, so the save sees them; only when a paste finished.
  useEffect(() => {
    if (saveNotesAfterPaste > 0) saveTaskChanges()
  }, [saveNotesAfterPaste])

  const handleDateChange = useCallback(
    (isoDate: string) => {
      updateTask.mutate({ id: task.id, changes: { due_date: isoDate }, original: task })
    },
    [task, updateTask]
  )

  const handleReminderChange = useCallback(
    (reminders: TaskReminder[]) => {
      updateTask.mutate({ id: task.id, changes: { reminders }, original: task })
    },
    [task, updateTask]
  )

  const handleRecurrenceChange = useCallback(
    ({ pattern, ...changes }: RecurrenceChange) => {
      void writeRepeatPattern(queryClient, task.id, pattern)
      updateTask.mutate({ id: task.id, changes, original: task })
    },
    [task, updateTask, queryClient]
  )

  const handlePriorityChange = useCallback(
    (priority: number) => {
      updateTask.mutate({ id: task.id, changes: { priority }, original: task })
    },
    [task, updateTask]
  )

  const setDateToToday = useCallback(() => {
    updateTask.mutate({ id: task.id, changes: { due_date: dueToday() }, original: task })
  }, [task, updateTask])

  const togglePopover = (popover: Exclude<CardPopover, null>) => {
    setActivePopover((prev) => (prev === popover ? null : popover))
  }

  // Handle keyboard shortcuts inside expanded task inputs
  const handleExpandedKeyDown = useCallback(
    async (e: React.KeyboardEvent) => {
      // Ctrl+Enter / ⌘Enter: save and close
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault()
        handleSave()
        collapseAll()
        return
      }
      // Ctrl+K / ⌘K: complete task
      if ((e.ctrlKey || e.metaKey) && e.key === 'k') {
        e.preventDefault()
        if (!task.done) {
          handleSave()
          if (await confirmTaskCompletion(task)) {
            completeTask.mutate(nestedDepth > 0 ? { task, suppressTopLevelUndo: true } : task)
            collapseAll()
          }
        }
        return
      }
      // Ctrl+T / ⌘T: set date to today
      if ((e.ctrlKey || e.metaKey) && e.key === 't') {
        e.preventDefault()
        setDateToToday()
        return
      }
    },
    [handleSave, collapseAll, completeTask, deleteTask, task, setDateToToday]
  )

  const handleFileDragOver = useCallback((e: React.DragEvent) => {
    if (e.dataTransfer.types.includes('Files')) {
      e.preventDefault()
      e.stopPropagation()
      setIsDragOver(true)
    }
  }, [])

  const handleFileDragLeave = useCallback((e: React.DragEvent) => {
    e.stopPropagation()
    setIsDragOver(false)
  }, [])

  const handleFileDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault()
      e.stopPropagation()
      setIsDragOver(false)
      const files = e.dataTransfer.files
      for (let i = 0; i < files.length; i++) {
        const file = files[i]
        const reader = new FileReader()
        reader.onload = () => {
          if (reader.result instanceof ArrayBuffer) {
            uploadFromDrop.mutate({
              taskId: task.id,
              fileData: new Uint8Array(reader.result),
              fileName: file.name,
              mimeType: file.type || 'application/octet-stream',
            })
          }
        }
        reader.readAsArrayBuffer(file)
      }
    },
    [task.id, uploadFromDrop]
  )

  const { hiddenLabelId } = useWorkMode()
  const labels = task.labels ?? []
  // A promise names its person on the meta line: the person's label chip would say it twice.
  // In Work mode the work label chip is also hidden by default to avoid repeating it on every row.
  const metaLabels = rowFieldShown(rowView, 'labels')
    ? rowLabels(labels, rowView).filter((label) => (!promise || label.id !== promise.person) && label.id !== hiddenLabelId)
    : []
  const projectSource = rowFieldShown(rowView, 'project') ? rowProjectSource(task.project_id, rowView, projectMeta !== undefined) : 'none'
  const showStart = rowFieldShown(rowView, 'start') && startDateOf(task) !== null
  const showEstimate = rowFieldShown(rowView, 'estimate')
  // The Blocked mark (design system 4): left out where Pro's After reason already says it.
  const showsBlocked = rowFieldShown(rowView, 'blocked') && !task.done && availability?.reasons[0] !== 'after'
  const blockers = useOpenBlockers(task, showsBlocked)
  const isRepeating = (task.repeat_after ?? 0) > 0 || (task.repeat_mode ?? 0) > 0
  // Comfortable, the notes show as a line of text, which takes the place of their icon (design system section 4).
  const comfortable = appConfig?.row_density === 'comfortable'
  // A list that names its row fields shows the notes line only when it lists `notes` (3.8).
  const notesShown = rowView.fields ? rowView.fields.includes('notes') : true
  const notesLine = notesShown && (comfortable || rowView.fields !== undefined) ? notesPreview(task.description) : ''
  const showNotesIcon = notesShown && notesLine === '' && hasNotesContent(task.description)
  const workMark = useWorkMark(task, rowView.showWorkMark === true)
  // The date phrases: the due phrase (or the day of the completion), then the block. A date-only due
  // date on the block's own day is left out, and the block is overdue in its place (contract 16.4).
  const blockDates = block ? rowDates(task.due_date, block) : null
  const showsDoneDay = (rowView.doneDay || rowView.logbook) && task.done
  const showsDue = rowFieldShown(rowView, 'due') && (blockDates?.showsDue ?? true)
  const dueForm = dueDateForm(task.due_date, useDueDateContext())
  const dateForms: RowDateForm[] = showsDoneDay ? [] : [...(showsDue && dueForm ? [dueForm] : []), ...(block ? (['block'] as const) : [])]
  // The trailing cluster stands on the title's last line, or on the line under it when it does not fit there (design system 4).
  const showsFlag = flagged && rowFieldShown(rowView, 'flag')
  const { place: clusterPlace, line: bodyRef, title: titleRef, cluster: clusterRef } = useClusterPlace(
    comfortable ? COMFORTABLE_TITLE_LINES : 1,
    isShortCluster(dateForms),
    `${isExpanded}|${showsFlag}|${dropError ?? ''}|${task.title}`,
  )
  const datePhrases = (showsDoneDay || dateForms.length > 0) && (
    <span data-row-dates className="inline-flex shrink-0 items-center gap-2 empty:hidden">
      {showsDoneDay ? (
        // A project's Completed list says the day of the completion instead (contract 12.6); the
        // Logbook, grouped by that day already, its time.
        <TaskDoneDay doneAt={task.done_at} format={rowView.logbook ? 'logbook.time' : 'logbook.group'} />
      ) : (
        <>
          {showsDue && <TaskDueBadge dueDate={task.due_date} />}
          {block && <TaskBlockBadge block={block} overdue={blockDates?.blockOverdue ?? false} />}
        </>
      )}
    </span>
  )
  // Assignees, the sync mark, the note link, the reminder bell and the dates last, so that nothing
  // moves a date; then the priority dot in a place of its own, beside the end of the body's lines.
  const clusterOverTitle = clusterPlace === 'title' && comfortable
  const trailing = (
    <span className={cn('flex h-5 shrink-0 items-center', clusterOverTitle ? 'absolute bottom-0 right-0' : 'relative')}>
      <span ref={clusterRef} data-row-cluster className="ml-1.5 inline-flex h-5 shrink-0 items-center gap-2 empty:hidden">
        {assignees.length > 0 && (
          <span role="img" aria-label={assignedWords(assignees, me?.id)} className="inline-flex">
            <AvatarStack people={assignees} size={18} max={2} surface="page" />
          </span>
        )}
        <TaskSyncIcon taskId={task.id} />
        <TaskLinkIcon description={task.description} />
        {((task.reminders?.length ?? 0) > 0 || hasPlaceReminder) && (
          <Bell className="h-3 w-3 shrink-0 text-text-secondary" aria-label={t('task.row.hasReminder')} />
        )}
        {datePhrases}
      </span>
      <PriorityMark priority={task.priority} className="absolute left-full top-[3px]" />
    </span>
  )
  const hasMeta =
    projectSource !== 'none' ||
    metaLabels.length > 0 ||
    subtaskCount > 0 ||
    isRepeating ||
    showNotesIcon ||
    (task.attachments?.length ?? 0) > 0 ||
    commentCount > 0 ||
    (nestedDepth === 0 && !!parentTitle(task)) ||
    (nestedDepth > 0 && parentProjectId !== undefined && parentProjectId !== task.project_id) ||
    unavailableReason !== null ||
    isNext ||
    workMark ||
    showStart ||
    showEstimate ||
    blockers.length > 0 ||
    !!promise

  // Collapsed row — entire row is draggable (PointerSensor distance:8 distinguishes click vs drag)
  if (!isExpanded) {
    return (
      <>
      <div
        ref={setRowElement}
        data-task-id={task.id}
        data-selected={isSelected ? '' : undefined}
        role="listitem"
        // Roving tabindex: the row the keyboard selection is on is the one Tab stop of the list.
        tabIndex={isFocused ? 0 : -1}
        onFocus={(e) => {
          // Keyboard focus anywhere in the row (the row itself, its checkbox) moves the keyboard selection here.
          if (!isFocused && e.target.matches(':focus-visible')) setFocusedTask(task.id)
          holdEngagement.onFocus(e)
        }}
        onBlur={holdEngagement.onBlur}
        onPointerEnter={holdEngagement.onPointerEnter}
        onPointerLeave={holdEngagement.onPointerLeave}
        className={cn(
          'vicu-task-fade group relative grid cursor-default grid-cols-[auto_minmax(0,1fr)] items-start gap-x-3 border-b border-[var(--border-color)] py-2.5 pr-[23px] transition-colors hover:bg-[var(--bg-hover)]',
          isSelected && 'bg-bg-selected ring-1 ring-inset ring-accent-blue/40',
          isFocused && !isSelected && !isExpanded && 'bg-accent-blue/8 ring-1 ring-inset ring-accent-blue/30',
          isDragging && 'opacity-30',
          isDragOver && 'ring-2 ring-inset ring-[var(--accent-blue)] bg-accent-blue/5',
          dropError && 'ring-2 ring-inset ring-danger bg-danger/5'
        )}
        style={{
          ...style,
          paddingLeft: `${16 + nestedDepth * 20}px`,
        }}
        onClick={(e) => {
          // Event handlers want current-at-click values — read them
          // imperatively instead of subscribing the row to every change.
          const { selectionAnchorId, selectedTaskIds, focusedTaskId } = useSelectionStore.getState()
          // Cmd/Ctrl-click: toggle this row in the multi-selection (no expand).
          if (e.metaKey || e.ctrlKey) {
            e.preventDefault()
            setExpandedTask(null)
            toggleSelected(task.id)
            setFocusedTask(task.id)
            return
          }
          // Shift-click: select the contiguous visual range from the anchor.
          if (e.shiftKey) {
            e.preventDefault()
            const order = orderedTaskIds()
            const anchor = selectionAnchorId ?? focusedTaskId ?? task.id
            const a = order.indexOf(anchor)
            const b = order.indexOf(task.id)
            if (a === -1 || b === -1) {
              selectOnly(task.id)
            } else {
              const [lo, hi] = a < b ? [a, b] : [b, a]
              setExpandedTask(null)
              setSelectedRange(order.slice(lo, hi + 1))
            }
            setFocusedTask(task.id)
            return
          }
          // Plain click: drop any multi-selection, then focus + expand as before.
          if (selectedTaskIds.size > 0) clearSelection()
          setFocusedTask(task.id)
          toggleExpandedTask(task.id)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') toggleExpandedTask(task.id)
          // Keys 1 to 6 give a verdict on a promise of theirs (design system 9).
          if (theirs && !task.done && e.target === e.currentTarget && !e.ctrlKey && !e.metaKey && !e.altKey) {
            if (verdictForKey(e.key)) {
              e.preventDefault()
              setVerdictKey(e.key)
              setVerdictOpen(true)
            }
          }
        }}
        onDragOver={handleFileDragOver}
        onDragLeave={handleFileDragLeave}
        onDrop={handleFileDrop}
        onContextMenu={(e) => {
          e.preventDefault()
          e.stopPropagation()
          const { selectedTaskIds } = useSelectionStore.getState()
          // Right-clicking outside the selection narrows it to just this row.
          if (!selectedTaskIds.has(task.id)) selectOnly(task.id)
          setFocusedTask(task.id)
          setContextMenu({ x: e.clientX, y: e.clientY })
        }}
        {...listeners}
      >
        <NestTarget task={task} />
        {theirs ? (
          <PersonMark name={promiseName} color={promisePerson?.hex_color} expanded={verdictOpen} onClick={() => setVerdictOpen((open) => !open)} />
        ) : (
          <TaskCheckbox task={task} suppressTopLevelUndo={nestedDepth > 0} />
        )}

        {/* Line 1 is the title, level with the checkbox; line 2 is the meta line, when there is one. All
            lines end 23 px from the row's edge; the priority dot stands in the room after them. */}
        <div ref={bodyRef} className="min-w-0">
          <div className={cn('relative', !comfortable && 'flex items-center')}>
            <span
              ref={titleRef}
              className={cn(
                'text-task-title',
                comfortable ? 'line-clamp-3 break-words' : 'block min-w-0 flex-1 truncate',
                task.done || (unavailableReason && !theirs) ? 'text-text-secondary' : 'text-text'
              )}
            >
              {dropError ? (
                <span className="text-danger">{dropError}</span>
              ) : (
                // The strike is drawn behind the text left to right when the task has just been completed.
                <span className={cn(task.done && !rowView.logbook && 'vicu-strike', task.done && !rowView.logbook && strikePlay && 'vicu-strike-play')}>{task.title}</span>
              )}
              {showsFlag && (
                <Flag role="img" aria-label={t('task.row.flagged')} className="ml-1.5 inline h-3 w-3 -translate-y-px fill-accent-orange text-accent-orange" />
              )}
            </span>
            {clusterPlace === 'title' && trailing}
          </div>
          {notesLine && (
            <div className="mt-0.5 flex items-center">
              <p className="min-w-0 flex-1 truncate text-meta font-normal text-text-secondary">{notesLine}</p>
              {clusterPlace === 'next' && trailing}
            </div>
          )}
          {clusterPlace === 'next' && !notesLine && !hasMeta && <div className="mt-0.5 flex justify-end">{trailing}</div>}
          {hasMeta && (
            <div className="mt-0.5 flex items-center">
              <div className="flex min-w-0 flex-1 items-center gap-x-2 overflow-hidden whitespace-nowrap text-meta text-text-secondary">
                {workMark && <WorkMark task={task} />}
                {isNext && (
                  <span className="vicu-chip shrink-0 rounded-chip bg-accent-blue/12 px-2 py-px text-chip leading-tight text-accent-blue" data-pro-next>
                    {t('task.row.next')}
                  </span>
                )}
                {unavailableReason && !theirs && <span className="min-w-0 shrink truncate" data-pro-reason>{unavailableReason}</span>}
                {promise && (theirs || mine) && <PromiseLine promise={promise} personName={promiseName} theirs={theirs} />}
                {promise?.words && <span className="min-w-0 shrink truncate italic">{t('task.row.promiseWords', { words: promise.words })}</span>}
                {promise && isSent(promise) && (
                  <span className="vicu-chip shrink-0 rounded-chip bg-accent-blue/12 px-2 py-px text-chip leading-tight text-accent-blue">{t('task.row.inRecap')}</span>
                )}
                {projectSource === 'group' && projectMeta && (
                  <RowProject title={projectMeta.title} color={projectMeta.color} />
                )}
                {projectSource === 'lookup' && <RowProjectLookup projectId={task.project_id} />}
                {showStart && <RowStart task={task} />}
                {showEstimate && <RowEstimate taskId={task.id} />}
                {metaLabels.map((l) => (
                  <span
                    key={l.id}
                    className="vicu-chip shrink-0 rounded-chip px-2 py-px text-chip leading-tight"
                    style={labelChipStyle(l.hex_color, isDark)}
                  >
                    {l.title}
                  </span>
                ))}
                {nestedDepth === 0 && parentTitle(task) && (
                  <span className="min-w-0 truncate">{t('task.row.subtaskOf', { title: parentTitle(task) })}</span>
                )}
                {nestedDepth > 0 && parentProjectId !== undefined && parentProjectId !== task.project_id && (
                  <span className="shrink-0">{t('task.row.differentProject')}</span>
                )}
                {blockers.length > 0 && <BlockedMark blockers={blockers} />}
                {subtaskCount > 0 && (
                  <button
                    type="button"
                    disabled={!canExpandSubtasks}
                    onClick={(e) => {
                      e.stopPropagation()
                      if (canExpandSubtasks) setSubtasksExpanded((expanded) => !expanded)
                    }}
                    className={cn(
                      'flex min-h-6 shrink-0 items-center justify-center gap-0.5',
                      canExpandSubtasks && 'rounded-control px-0.5 hover:bg-bg-hover hover:text-text',
                    )}
                    aria-label={t('task.row.subtasksComplete', { progress: checklistLabel(progress.completed, progress.total) })}
                    aria-expanded={canExpandSubtasks ? subtasksExpanded : undefined}
                  >
                    {canExpandSubtasks && (
                      <ChevronRight className={cn('h-3 w-3 transition-transform duration-fade-fast', subtasksExpanded && 'rotate-90')} />
                    )}
                    <ListChecks className="h-3 w-3" />
                    <span>{checklistLabel(progress.completed, progress.total)}</span>
                  </button>
                )}
                {showNotesIcon && (
                  <AlignLeft className="h-3 w-3 shrink-0" aria-label={t('task.row.hasNotes')} />
                )}
                {isRepeating && <Repeat className="h-3 w-3 shrink-0" aria-label={t('task.row.repeats')} />}
                {(task.attachments?.length ?? 0) > 0 && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation()
                      toggleExpandedTask(task.id)
                      setActivePopover('attachment')
                    }}
                    className="relative shrink-0 after:absolute after:-inset-1.5 after:content-[''] hover:text-text"
                    aria-label={t('task.row.attachments')}
                  >
                    <Paperclip className="h-3 w-3" />
                  </button>
                )}
                {commentCount > 0 && (
                  <button
                    type="button"
                    onClick={(e) => {
                      // Opens the card and its comments together, like the paperclip opens attachments.
                      e.stopPropagation()
                      const { selectedTaskIds } = useSelectionStore.getState()
                      if (selectedTaskIds.size > 0) clearSelection()
                      setFocusedTask(task.id)
                      setExpandedTask(task.id)
                      useUIStore.getState().setCommentsPaneOpen(true)
                    }}
                    className={cn(
                      'flex min-h-6 shrink-0 items-center gap-1 rounded-control px-1 hover:bg-bg-hover hover:text-text',
                      unread && 'font-semibold text-accent-blue',
                    )}
                    aria-label={commentCountWords(commentCount, unread)}
                  >
                    <span className="relative inline-flex">
                      <MessageSquare className="h-3 w-3" aria-hidden="true" />
                      {unread && (
                        <span
                          aria-hidden="true"
                          className="vicu-unread-dot absolute -right-[3px] -top-[2px] h-1.5 w-1.5 rounded-full bg-accent-blue"
                          style={{ boxShadow: '0 0 0 1.5px var(--bg-primary)' }}
                        />
                      )}
                    </span>
                    <span aria-hidden="true">{commentCount}</span>
                  </button>
                )}
              </div>
              {clusterPlace === 'next' && !notesLine && trailing}
            </div>
          )}
        </div>
        {theirs && verdictOpen && (
          <div className="col-span-2 pb-1 pl-8 pt-2">
            <VerdictBar
              task={task}
              personName={promiseName}
              canSnooze={canSnooze(task, promise, readVerdictSnoozes(appConfig?.pro_verdict_snooze)[String(task.id)])}
              pendingKey={verdictKey}
              onDone={() => {
                setVerdictKey(null)
                setVerdictOpen(false)
              }}
            />
          </div>
        )}
      </div>
      {contextMenu && (
        <TaskContextMenu
          fallbackTask={task}
          x={contextMenu.x}
          y={contextMenu.y}
          reorderable={reorderable}
          onClose={() => setContextMenu(null)}
        />
      )}
      {canExpandSubtasks && subtasksExpanded && directSubtasks.map((child) => (
        <TaskRow
          key={child.id}
          task={child}
          sortable={false}
          nestedDepth={nestedDepth + 1}
          parentProjectId={task.project_id}
          parentTask={task}
        />
      ))}
      {hasOpenedSubtask && !(canExpandSubtasks && subtasksExpanded) && (
        <OpenedSubtaskRows parent={task} nestedDepth={nestedDepth} />
      )}
      </>
    )
  }

  // Expanded card — pop-out style
  return (
    <div
      data-task-id={task.id}
      data-task-card=""
      role="listitem"
      className={cn(
        // Two columns, the checkbox and the body: the notes, subtasks and property bar sit under the title.
        // The surface is bg.card; in dark it is lifted by a 1 px white-at-8% edge instead of a shadow.
        'vicu-task-fade vicu-card mx-2 my-1 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 rounded-card border border-[var(--border-color)] bg-bg-card px-4 shadow-md dark:border-white/8 dark:shadow-none',
        isDragOver && 'ring-2 ring-[var(--accent-blue)] bg-accent-blue/5',
        dropError && 'ring-2 ring-danger bg-danger/5'
      )}
      onKeyDown={handleExpandedKeyDown}
      onFocus={holdEngagement.onFocus}
      onBlur={holdEngagement.onBlur}
      onPointerEnter={holdEngagement.onPointerEnter}
      onPointerLeave={holdEngagement.onPointerLeave}
      onDragOver={handleFileDragOver}
      onDragLeave={handleFileDragLeave}
      onDrop={handleFileDrop}
    >
      {/* Title row */}
      <TaskCheckbox task={task} className="mt-3" suppressTopLevelUndo={nestedDepth > 0} />
      <div className="flex min-w-0 items-start gap-3 pt-3">
        <TaskTitleEditor
          ref={titleEditorRef}
          task={task}
          onSave={saveTaskChanges}
          onSubmit={() => descEditorRef.current?.commands.focus('end')}
          onCancel={collapseAll}
          onPasteImages={pasteImagesFromTitle}
        />
        <TaskSyncIcon taskId={task.id} />
        <TaskLinkIcon description={task.description} />
        {(task.attachments?.length ?? 0) > 0 && (
          <button
            ref={headerAttachmentButtonRef}
            type="button"
            aria-haspopup="dialog"
            aria-expanded={activePopover === 'attachment'}
            onClick={() => togglePopover('attachment')}
            className="relative shrink-0 text-[var(--text-secondary)] after:absolute after:-inset-1.5 after:content-['']"
            title={t('task.row.attachments')}
          >
            <Paperclip className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {/* Description */}
      <div className="col-start-2 pt-2">
        <FoldedNotes>
        <TaskDescription
          taskId={task.id}
          value={editDescription}
          onChange={setEditDescription}
          onBlur={handleSave}
          onKeyDown={(e) => {
            // Escape is the only shortcut that needs handling inside the editor —
            // outer handleExpandedKeyDown catches Ctrl+Enter / Ctrl+K / Ctrl+T via bubbling.
            if (e.key === 'Escape') {
              e.preventDefault()
              handleSave()
              collapseAll()
              return true
            }
            return false
          }}
          onReady={(normalized) => {
            descBaselineRef.current = normalized
            // The editor's text was loaded from these notes: they are the base of its next save.
            descBaseRef.current = rawDescriptionRef.current
            setEditDescription(normalized)
          }}
          editorRef={descEditorRef}
          imagesRef={descImagesRef}
          placeholder={t('task.row.notes')}
        />
        </FoldedNotes>
      </div>

      {/* Existing subtasks stay visible; the action button toggles the add input. */}
      <div className="col-start-2">
        <SubtaskList parentTask={task} showInput={activePopover === 'subtasks'} busyRef={subtaskBusyRef} />
      </div>

      {/* Relations by kind (cross-app semantics 3.10); Add relation is the chip below and each kind's +. */}
      <TaskRelationsSection task={task} />

      {/* Properties: chips for what is set, quiet "+" buttons for what is not; Info and Delete under More. */}
      <TaskCardBar
        task={task}
        active={activePopover}
        onToggle={togglePopover}
        onOpen={setActivePopover}
        onClose={() => setActivePopover(null)}
        attachmentInvokers={attachmentInvokers}
        onDateChange={handleDateChange}
        onRecurrenceChange={handleRecurrenceChange}
        onPriorityChange={handlePriorityChange}
        onReminderChange={handleReminderChange}
        onProjectChange={(pid) => updateTask.mutate({ id: task.id, changes: { project_id: pid }, original: task })}
        collab={cardCollab}
        onDelete={async () => {
          setActivePopover(null)
          if (taskDescendants(task).length > 0) {
            setStructuralDeleteOpen(true)
            return
          }
          const ok = await confirmDelete(t('task.confirm.deleteTask'))
          if (ok) {
            deleteTask.mutate({ task })
            collapseAll()
          }
        }}
      />
      <div className="col-span-2">
      <ConfirmDialog {...dialogProps} />
      <ConfirmDialog
        open={structuralDeleteOpen}
        message={t('task.confirm.taskHasSubtasks', { count: taskDescendants(task).length })}
        confirmLabel={t('task.confirm.deleteAll')}
        onConfirm={() => {
          setStructuralDeleteOpen(false)
          deleteTask.mutate({ task, deleteSubtasks: true })
          collapseAll()
        }}
        secondaryLabel={t('task.confirm.keepSubtasks')}
        onSecondary={() => {
          setStructuralDeleteOpen(false)
          deleteTask.mutate({ task, deleteSubtasks: false })
          collapseAll()
        }}
        onCancel={() => setStructuralDeleteOpen(false)}
      />
      </div>
    </div>
  )
}

const SortableTaskRow = memo(function SortableTaskRow(props: TaskRowProps) {
  const sortable = !!props.sortable
  const drag = useSortableRow(props.task, sortable)
  return <TaskRowInner task={props.task} nestedDepth={props.nestedDepth} parentProjectId={props.parentProjectId} projectMeta={props.projectMeta} drag={drag} reorderable={sortable} />
}, sameRowProps)

const DraggableTaskRow = memo(function DraggableTaskRow(props: TaskRowProps) {
  const drag = useDraggableRow(props.task, props.parentTask)
  return <TaskRowInner task={props.task} nestedDepth={props.nestedDepth} parentProjectId={props.parentProjectId} projectMeta={props.projectMeta} drag={drag} />
}, sameRowProps)

/**
 * The subtasks opened from `parent`'s card. They come from the parent's fetched subtask list (the
 * one the card showed), which edits and deletes keep up to date.
 */
function OpenedSubtaskRows({ parent, nestedDepth }: { parent: Task; nestedDepth: number }) {
  const opened = useSelectionStore((s) => s.openedSubtasks)
  const { data: fetched } = useSubtasks(parent.id)
  const subtasks = fetched ?? parent.related_tasks?.subtask ?? []
  return (
    <>
      {subtasks
        .filter((child) => opened.some((entry) => entry.parentId === parent.id && entry.id === child.id))
        .map((child) => (
          <TaskRow
            key={child.id}
            task={child}
            sortable={false}
            nestedDepth={nestedDepth + 1}
            parentProjectId={parent.project_id}
            parentTask={parent}
          />
        ))}
    </>
  )
}

export const TaskRow = memo(function TaskRow(props: TaskRowProps) {
  // `sortable` follows the list's task order (cross-app semantics 12.4) and changes when a due date
  // is set or cleared. The kind of row must not follow it: another component type would remount the
  // row and lose what its open card holds (the popover being used, focus, a draft).
  return props.inSortableList ? <SortableTaskRow {...props} /> : <DraggableTaskRow {...props} />
}, sameRowProps)
