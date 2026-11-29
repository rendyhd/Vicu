import { useEffect, useMemo, useState, useRef, type KeyboardEvent, type MutableRefObject } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import {
  ArrowDown,
  ArrowDownToLine,
  ArrowUp,
  ArrowUpDown,
  ArrowUpRight,
  ArrowUpToLine,
  Copy,
  CornerLeftUp,
  GripVertical,
  ListPlus,
  MoreHorizontal,
  Pencil,
  RotateCcw,
  Search,
  Trash2,
} from 'lucide-react'
import { DndContext, PointerSensor, useSensor, useSensors, type DragEndEvent, type DragMoveEvent, type DragStartEvent } from '@dnd-kit/core'
import { SortableContext, useSortable, verticalListSortingStrategy, type SortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { useQueryClient } from '@tanstack/react-query'
import { useSyncedPrefs, writeSyncedPrefs } from '@/hooks/use-synced-prefs'
import { isTempTaskId } from '@/lib/pending-cache'
import {
  doneLayout,
  filterSubtasks,
  findSubtasks,
  hasLegacyOrder,
  hasSubtaskPosition,
  orderSubtasks,
  planDoneToEnd,
  planSortAZ,
  planSubtaskMove,
  readSubtaskDone,
  subtaskDoneKey,
  subtaskOrderKey,
  titleCompare,
  type ShownSubtask,
  type SubtaskDoneSetting,
  type SubtaskOrderPlan,
} from '../../../shared/subtask-order'
import { useSubtasks } from '@/hooks/use-subtasks'
import { useMoveSubtasks, useSubtaskPositions } from '@/hooks/use-subtask-positions'
import { useCreateSubtask, useCompleteTask, useDeleteTask, useUncompleteTask, useUpdateTask } from '@/hooks/use-task-mutations'
import { useDuplicateTasks } from '@/hooks/use-duplicate-tasks'
import { useCollabMe, useProjectAccess } from '@/hooks/use-project-access'
import { api } from '@/lib/api'
import { cn } from '@/lib/cn'
import { displayName } from '@/lib/collaboration'
import { confirmDelete } from '@/lib/confirm-bridge'
import { shortcutHint } from '@/lib/shortcut-hint'
import { moveTargetInOrder, stepTarget, type SubtaskStep } from '@/lib/subtask-moves'
import { renamedSubtaskTitle, taskDescendants } from '@/lib/task-hierarchy'
import type { Task } from '@/lib/vikunja-types'
import { confirmTaskCompletion } from '@/lib/task-completion'
import { useSelectionStore } from '@/stores/selection-store'
import { toast } from '@/stores/toast-store'
import { Menu, MenuCheckItem, MenuItem, MenuSeparator } from '../overlay/Menu'
import { Tooltip } from '../overlay/Tooltip'
import { SubtaskPickerPopover } from './SubtaskPickerPopover'
import { useSubtaskAttach } from '@/hooks/use-subtask-attach'
import { besidePointer } from '@/lib/drag-overlay'
import { LeaveParentHint } from './TaskDragOverlay'

interface SubtaskListProps {
  parentTask: Task
  showInput?: boolean
  /**
   * Set on every render: whether the list holds what a read of the open card must not replace
   * (a drag, a rename, text in the add or find field, a move being written; section 19.5).
   */
  busyRef?: MutableRefObject<boolean>
}

const ACTION_BUTTON =
  'flex h-6 w-6 shrink-0 items-center justify-center rounded-control text-text-secondary transition-colors duration-fade-fast hover:bg-bg-hover hover:text-text'

const NO_STEPS: Record<SubtaskStep, boolean> = { top: false, up: false, down: false, bottom: false }

/** The rows stay where they are: a drag that cannot reorder, or one outside the card. */
const NO_SHIFT: SortingStrategy = () => null

interface Point {
  x: number
  y: number
}

function pointerOf(event: Event, delta: Point): Point | null {
  if (!('clientX' in event)) return null
  const { clientX, clientY } = event as PointerEvent
  return { x: clientX + delta.x, y: clientY + delta.y }
}

const hint = (spec: string) => shortcutHint(spec, window.api.platform === 'darwin')

/**
 * A task's subtasks in the open card (cross-app semantics 19): ordered by their positions in the
 * parent project's order view, which everyone on a shared project reads; done ones where the
 * account's `subtask_done.<taskId>` puts them; the add field also finds; each row has a menu.
 */
export function SubtaskList({ parentTask, showInput = false, busyRef }: SubtaskListProps) {
  const { t, i18n } = useTranslation()
  const queryClient = useQueryClient()
  const embeddedSubtasks = parentTask.related_tasks?.subtask ?? []
  const { data: fetchedSubtasks, isLoading, dataUpdatedAt, errorUpdatedAt } = useSubtasks(parentTask.id, { readOnOpen: true })
  const serverOrder = fetchedSubtasks ?? embeddedSubtasks
  const { snapshot } = useSyncedPrefs()
  const legacyValue = snapshot.values[subtaskOrderKey(parentTask.id)]
  const legacy = hasLegacyOrder(legacyValue)
  const doneSetting = readSubtaskDone(snapshot.values[subtaskDoneKey(parentTask.id)])
  const positions = useSubtaskPositions(parentTask, serverOrder)
  const access = useProjectAccess(parentTask.project_id)
  const me = useCollabMe()
  const moveSubtasks = useMoveSubtasks(parentTask.id)
  // The order a move shows while its positions are written (and before a version 1 entry is cleared).
  const [pendingOrder, setPendingOrder] = useState<number[] | null>(null)

  const subtasks = useMemo(() => {
    const ordered = orderSubtasks(serverOrder, (st) => positions.byId.get(st.id)?.position, legacyValue)
    if (!pendingOrder) return ordered
    const place = new Map(pendingOrder.map((id, index) => [id, index]))
    return [...ordered].sort((a, b) => (place.get(a.id) ?? Number.MAX_SAFE_INTEGER) - (place.get(b.id) ?? Number.MAX_SAFE_INTEGER))
  }, [serverOrder, positions.byId, legacyValue, pendingOrder])
  const orderIds = useMemo(() => subtasks.map((st) => st.id), [subtasks])
  const byId = useMemo(() => new Map(subtasks.map((st) => [st.id, st])), [subtasks])

  // What the card showed when it opened is the first read after that, not an older copy in a cache
  // (the parent's own row, or this list from an earlier opening): only changes after it count as
  // arriving or becoming done while the card is open.
  const openedAt = useRef(Date.now())
  // A read that failed (offline) settles it too: the copy there is is what the card shows.
  const settled = (!!fetchedSubtasks && dataUpdatedAt >= openedAt.current) || errorUpdatedAt >= openedAt.current

  // Section 19.2: a subtask that becomes done while the card is open keeps its place until the card
  // is opened again; one reopened goes back at once.
  const [held, setHeld] = useState<ReadonlySet<number>>(() => new Set())
  const doneBefore = useRef<Map<number, boolean> | null>(null)
  useEffect(() => {
    const before = doneBefore.current
    doneBefore.current = settled ? new Map(serverOrder.map((st) => [st.id, st.done])) : null
    if (!before || !settled) return
    setHeld((current) => {
      let next: Set<number> | null = null
      for (const st of serverOrder) {
        if (st.done && before.get(st.id) === false && !current.has(st.id)) (next ??= new Set(current)).add(st.id)
        if (!st.done && current.has(st.id)) (next ??= new Set(current)).delete(st.id)
      }
      return next ?? current
    })
  }, [serverOrder, settled])

  // Section 19.5: on a shared project, a subtask someone else made that arrives while the card is
  // open shows their name until the card closes.
  const seen = useRef<Set<number>>(new Set())
  const seenSettled = useRef(false)
  const [arrived, setArrived] = useState<ReadonlySet<number>>(() => new Set())
  useEffect(() => {
    const ids = serverOrder.map((st) => st.id)
    if (!seenSettled.current) {
      for (const id of ids) seen.current.add(id)
      seenSettled.current = settled
      return
    }
    const fresh = ids.filter((id) => !seen.current.has(id))
    if (fresh.length === 0) return
    for (const id of fresh) seen.current.add(id)
    setArrived((current) => new Set([...current, ...fresh]))
  }, [serverOrder, settled])
  const addedBy = (st: Task): string | undefined => {
    if (!access.shared || !arrived.has(st.id) || !me) return undefined
    const creator = positions.byId.get(st.id)?.created_by ?? st.created_by
    if (!creator || creator.id === me.id) return undefined
    return t('task.subtask.addedBy', { name: displayName(creator) })
  }

  const [findOpen, setFindOpen] = useState(false)
  const [findText, setFindText] = useState('')
  const findRef = useRef<HTMLInputElement>(null)
  const [showHiddenDone, setShowHiddenDone] = useState(false)
  const [sortOpen, setSortOpen] = useState(false)
  const sortRef = useRef<HTMLButtonElement>(null)
  const [dragging, setDragging] = useState(false)
  const editingIds = useRef(new Set<number>())
  const [placeAfter, setPlaceAfter] = useState<{ copy: number; after: number } | null>(null)

  // Section 19.1: a move writes positions, so it needs write access, the order view, every
  // subtask's position read, and ids the server has.
  const orderable = subtasks.filter((st) => st.project_id === parentTask.project_id && !isTempTaskId(st.id))
  const positionsRead = orderable.every((st) => positions.readIds.has(st.id))
  const canReorder = access.permission >= 1
    && positions.viewId !== null
    && positionsRead
    && !isTempTaskId(parentTask.id)
    && !subtasks.some((st) => isTempTaskId(st.id))
    && !moveSubtasks.isPending
  const finding = findOpen && findText.trim() !== ''
  const canMove = canReorder && subtasks.length > 1 && !finding
  // Section 24.6: a subtask dragged out of the card is a task of its own again, which needs write
  // access to the parent and ids the server has.
  const canDetach = access.permission >= 1 && !isTempTaskId(parentTask.id)
  const rowReorders = (st: Task) => canMove && st.project_id === parentTask.project_id
  const rowDrags = (st: Task) => rowReorders(st) || (canDetach && !isTempTaskId(st.id))
  const shown: ShownSubtask[] = useMemo(() => subtasks.map((st) => {
    const position = positions.byId.get(st.id)?.position
    return { id: st.id, position: hasSubtaskPosition(position) ? position : null, elsewhere: st.project_id !== parentTask.project_id }
  }), [subtasks, positions.byId, parentTask.project_id])

  const layout = useMemo(() => doneLayout(subtasks, doneSetting, held), [subtasks, doneSetting, held])
  const restShown = doneSetting === 'end' || (doneSetting === 'hide' && showHiddenDone) || doneSetting === null
  const matching = useMemo(
    () => (finding ? new Set(filterSubtasks(subtasks, findText).map((st) => st.id)) : null),
    [finding, subtasks, findText],
  )
  const visible = (ids: number[]) => (matching ? ids.filter((id) => matching.has(id)) : ids)
  const mainRows = visible(layout.main)
  const restRows = visible(layout.rest)

  const runPlan = (plan: SubtaskOrderPlan | null, focusId?: number) => {
    if (!plan || positions.viewId === null) return
    if (plan.writes.length === 0 && !plan.clearLegacy) return
    setPendingOrder(plan.order)
    moveSubtasks.mutate({ plan, viewId: positions.viewId }, { onSettled: () => setPendingOrder(null) })
    if (focusId !== undefined) {
      requestAnimationFrame(() => {
        listRef.current?.querySelector<HTMLElement>(`[data-subtask-title="${focusId}"]`)?.focus()
      })
    }
  }
  const partOf = (id: number) => (layout.rest.includes(id) ? layout.rest : layout.main)
  const moveInPart = (id: number, to: number, focus: boolean) => {
    const target = moveTargetInOrder(orderIds, partOf(id), id, to)
    if (target === null) return
    runPlan(planSubtaskMove(shown, id, target, legacy), focus ? id : undefined)
  }
  const stepsFor = (st: Task): Record<SubtaskStep, boolean> => {
    if (!canMove || st.project_id !== parentTask.project_id) return NO_STEPS
    const part = partOf(st.id)
    return {
      top: stepTarget(part, st.id, 'top') !== null,
      up: stepTarget(part, st.id, 'up') !== null,
      down: stepTarget(part, st.id, 'down') !== null,
      bottom: stepTarget(part, st.id, 'bottom') !== null,
    }
  }
  const step = (st: Task, which: SubtaskStep) => {
    if (!stepsFor(st)[which]) return
    const to = stepTarget(partOf(st.id), st.id, which)
    if (to !== null) moveInPart(st.id, to, true)
  }

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }))
  // The subtask being dragged, and where the pointer is once it has left the card (section 24.6).
  const [dragId, setDragId] = useState<number | null>(null)
  const [outsideAt, setOutsideAt] = useState<Point | null>(null)
  const endDrag = () => {
    setDragging(false)
    setDragId(null)
    setOutsideAt(null)
  }
  const onDragStart = ({ active }: DragStartEvent) => {
    setDragging(true)
    setDragId(active.id as number)
  }
  const onDragMove = ({ activatorEvent, delta }: DragMoveEvent) => {
    const pointer = pointerOf(activatorEvent, delta)
    const card = listRef.current?.closest('[data-task-card]')
    if (!pointer || !card) return
    const box = card.getBoundingClientRect()
    const inside = pointer.x >= box.left && pointer.x <= box.right && pointer.y >= box.top && pointer.y <= box.bottom
    setOutsideAt(inside || !canDetach ? null : pointer)
  }
  const onDragEnd = ({ active, over }: DragEndEvent) => {
    const leaving = outsideAt !== null
    endDrag()
    const id = active.id as number
    const st = byId.get(id)
    if (!st) return
    if (leaving) {
      subtaskAttach.detach(st, parentTask.id)
      return
    }
    if (!over || active.id === over.id || !rowReorders(st)) return
    const part = partOf(id)
    const to = part.indexOf(over.id as number)
    if (to < 0) return
    moveInPart(id, to, false)
  }
  // The grabbing cursor and no hover anywhere while a subtask is dragged, as for a row (index.css):
  // dragged out of the card, it passes over the list.
  useEffect(() => {
    if (!dragging) return
    const root = document.documentElement
    root.setAttribute('data-dragging', '')
    return () => root.removeAttribute('data-dragging')
  }, [dragging])
  const dragged = dragId !== null ? byId.get(dragId) : undefined
  const sorting: SortingStrategy = dragged && rowReorders(dragged) && !outsideAt ? verticalListSortingStrategy : NO_SHIFT

  const sortAZ = () => runPlan(planSortAZ(shown.map((item) => ({ ...item, title: byId.get(item.id)?.title ?? '' })), titleCompare(i18n.language), legacy))
  const doneToEnd = () => runPlan(planDoneToEnd(shown.map((item) => ({ ...item, done: byId.get(item.id)?.done === true })), legacy))
  const setDone = (setting: SubtaskDoneSetting) => {
    void writeSyncedPrefs(queryClient, { [subtaskDoneKey(parentTask.id)]: doneSetting === setting ? null : setting })
  }

  const createSubtask = useCreateSubtask()
  const completeTask = useCompleteTask()
  const uncompleteTask = useUncompleteTask()
  const updateTask = useUpdateTask()
  const deleteTask = useDeleteTask()
  const duplicate = useDuplicateTasks()
  const openSubtask = useSelectionStore((s) => s.openSubtask)
  const [newTitle, setNewTitle] = useState('')
  // Cross-app semantics 24: an existing task put under this one, or a subtask taken out.
  const subtaskAttach = useSubtaskAttach()
  const [pickingExisting, setPickingExisting] = useState(false)
  const existingRef = useRef<HTMLButtonElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)

  if (busyRef) {
    busyRef.current = dragging
      || newTitle !== ''
      || findText !== ''
      || editingIds.current.size > 0
      || moveSubtasks.isPending
      || placeAfter !== null
  }

  useEffect(() => {
    if (showInput) inputRef.current?.focus()
  }, [showInput, isLoading])

  useEffect(() => {
    if (findOpen) findRef.current?.focus()
  }, [findOpen])

  // Adding several in a row: each new row pushes the input down, so it follows.
  useEffect(() => {
    if (document.activeElement === inputRef.current) {
      inputRef.current?.scrollIntoView({ block: 'nearest' })
    }
  }, [subtasks.length])

  // Section 19.4: a copy goes right after its original once the server has it among the subtasks
  // and its position has been read.
  useEffect(() => {
    if (!placeAfter) return
    const { copy, after } = placeAfter
    if (!byId.has(copy) || !positions.readIds.has(copy) || !canReorder) return
    setPlaceAfter(null)
    const from = orderIds.indexOf(copy)
    const at = orderIds.indexOf(after)
    if (from < 0 || at < 0) return
    runPlan(planSubtaskMove(shown, copy, from > at ? at + 1 : at, legacy))
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs when the copy has been read
  }, [placeAfter, byId, positions.readIds, canReorder])

  const handleSubmit = () => {
    const trimmed = newTitle.trim()
    if (!trimmed) return
    createSubtask.mutate(
      { parentTask, title: trimmed },
      { onSuccess: () => setNewTitle('') }
    )
  }

  const rename = (subtask: Task, draft: string) => {
    const title = renamedSubtaskTitle(subtask, draft)
    if (title) updateTask.mutate({ id: subtask.id, changes: { title }, original: subtask })
  }

  const toggleDone = async (st: Task) => {
    // A done subtask reopens here, under its parent: never as a top-level row (rendyhd/Vicu#76).
    if (st.done) uncompleteTask.mutate({ task: st, suppressTopLevelUndo: true })
    else if (await confirmTaskCompletion(st)) {
      completeTask.mutate({ task: st, suppressTopLevelUndo: true })
    }
  }

  const duplicateSubtask = async (st: Task) => {
    const [copy] = await duplicate([st])
    if (!copy) return
    if (isTempTaskId(copy.id)) {
      toast.error(t('task.subtask.copyNotLinked', { parent: parentTask.title }))
      return
    }
    const linked = await api.createTaskRelation(parentTask.id, copy.id, 'subtask')
    if (!linked.success) {
      toast.error(t('task.subtask.copyNotLinked', { parent: parentTask.title }))
      return
    }
    setPlaceAfter({ copy: copy.id, after: st.id })
    void queryClient.invalidateQueries({ queryKey: ['task-detail', parentTask.id] })
  }

  const remove = async (subtask: Task, returnFocusTo: HTMLElement | null) => {
    // The parent's subtask list does not say whether a subtask has subtasks of its own: read it.
    const result = await api.fetchTaskById(subtask.id)
    const task = result.success ? (result.data as Task) : subtask
    const count = taskDescendants(task).length
    let deleteSubtasks = true
    if (count > 0) {
      const deleteChildren = await confirmDelete(
        t('task.confirm.deleteSubtaskWithChildren', { count }),
        { force: true, confirmLabel: t('task.confirm.deleteAll'), destructive: true, returnFocusTo },
      )
      if (!deleteChildren) {
        const keepChildren = await confirmDelete(
          t('task.confirm.keepChildren', { count }),
          { force: true, confirmLabel: t('task.confirm.keepSubtasks'), destructive: false, returnFocusTo },
        )
        if (!keepChildren) return
        deleteSubtasks = false
      }
    } else if (!(await confirmDelete(t('task.confirm.deleteSubtask'), { returnFocusTo }))) {
      return
    }
    // Focus moves to the next subtask (or the one before) once this row is gone.
    const titles = [...(listRef.current?.querySelectorAll<HTMLElement>('[data-subtask-title]') ?? [])]
    const at = titles.findIndex((el) => el.dataset.subtaskTitle === String(subtask.id))
    const next = titles[at + 1] ?? titles[at - 1]
    deleteTask.mutate({ task, deleteSubtasks })
    if (next) requestAnimationFrame(() => next.focus())
  }

  // Section 19.3: the add field also finds; a done match can be ticked off again.
  const matches = useMemo(
    () => findSubtasks(subtasks, newTitle).map((id) => byId.get(id)!).filter(Boolean),
    [subtasks, newTitle, byId],
  )

  if (isLoading && subtasks.length === 0 && showInput) {
    return <div className="py-1 text-caption text-text-secondary">{t('task.subtask.loading')}</div>
  }

  if (subtasks.length === 0 && !showInput) return null

  const doneCount = subtasks.filter((st) => st.done).length
  const renderRow = (id: number) => {
    const st = byId.get(id)
    if (!st) return null
    return (
      <SubtaskRow
        key={st.id}
        subtask={st}
        canMove={rowDrags(st)}
        leaving={dragId === st.id && outsideAt !== null}
        steps={stepsFor(st)}
        addedBy={addedBy(st)}
        onStep={(which) => step(st, which)}
        onComplete={() => void toggleDone(st)}
        onRename={(draft) => rename(st, draft)}
        onEditingChange={(editing) => {
          if (editing) editingIds.current.add(st.id)
          else editingIds.current.delete(st.id)
        }}
        onOpen={() => openSubtask(parentTask.id, st.id)}
        onDuplicate={() => void duplicateSubtask(st)}
        onDelete={(returnFocusTo) => void remove(st, returnFocusTo)}
        onDetach={() => subtaskAttach.detach(st, parentTask.id)}
      />
    )
  }

  return (
    <div className="mt-2">
      {subtasks.length > 0 && (
        <div className="mb-1 flex items-center gap-1">
          <span className="min-w-0 flex-1 truncate text-caption text-text-secondary">
            {t('task.subtask.header', { done: doneCount, total: subtasks.length })}
          </span>
          <Tooltip label={t('task.subtask.find')}>
            <button
              type="button"
              aria-label={t('task.subtask.find')}
              aria-pressed={findOpen}
              onClick={() => {
                if (findOpen) setFindText('')
                setFindOpen((open) => !open)
              }}
              className={cn(ACTION_BUTTON, findOpen && 'bg-bg-hover text-text')}
            >
              <Search className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </Tooltip>
          <Tooltip label={t('task.subtask.sort')}>
            <button
              ref={sortRef}
              type="button"
              aria-label={t('task.subtask.sort')}
              aria-haspopup="menu"
              aria-expanded={sortOpen}
              onClick={() => setSortOpen((open) => !open)}
              className={ACTION_BUTTON}
            >
              <ArrowUpDown className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </Tooltip>
          {sortOpen && (
            <Menu anchorRef={sortRef} label={t('task.subtask.sort')} placement="bottom-end" onClose={() => setSortOpen(false)}>
              {canReorder && subtasks.length > 1 && (
                <>
                  <MenuItem onSelect={sortAZ}>{t('task.subtask.sortAZ')}</MenuItem>
                  <MenuItem onSelect={doneToEnd}>{t('task.subtask.doneToEnd')}</MenuItem>
                  <MenuSeparator />
                </>
              )}
              <MenuCheckItem checked={doneSetting === 'end'} onSelect={() => setDone('end')}>{t('task.subtask.keepDoneAtEnd')}</MenuCheckItem>
              <MenuCheckItem checked={doneSetting === 'hide'} onSelect={() => setDone('hide')}>{t('task.subtask.hideDone')}</MenuCheckItem>
            </Menu>
          )}
        </div>
      )}
      {findOpen && subtasks.length > 0 && (
        <div className="mb-1 flex items-center gap-2">
          <Search className="h-3.5 w-3.5 shrink-0 text-text-secondary" aria-hidden="true" />
          <input
            ref={findRef}
            type="text"
            value={findText}
            aria-label={t('task.subtask.find')}
            placeholder={t('task.subtask.findPlaceholder')}
            onChange={(e) => setFindText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                // Only Find closes, not the card.
                e.preventDefault()
                e.stopPropagation()
                setFindText('')
                setFindOpen(false)
              }
            }}
            className="flex-1 bg-transparent text-xs text-text placeholder:text-text-secondary focus:outline-none"
          />
        </div>
      )}
      {subtasks.length > 0 && (
        <div ref={listRef} className="mb-1 flex flex-col gap-0.5">
          <DndContext
            sensors={sensors}
            onDragStart={onDragStart}
            onDragMove={onDragMove}
            onDragCancel={endDrag}
            onDragEnd={onDragEnd}
          >
            <SortableContext items={mainRows} strategy={sorting}>
              {mainRows.map(renderRow)}
            </SortableContext>
            {doneSetting === 'end' && restRows.length > 0 && (
              <div className="mt-1 px-1 text-caption text-text-secondary" role="heading" aria-level={4}>
                {t('task.subtask.doneHeading')}
              </div>
            )}
            {doneSetting === 'hide' && layout.rest.length > 0 && (
              <button
                type="button"
                aria-expanded={showHiddenDone}
                onClick={() => setShowHiddenDone((open) => !open)}
                className="mt-0.5 self-start rounded-control px-1 py-0.5 text-caption text-text-secondary hover:bg-bg-hover hover:text-text"
              >
                {t('task.subtask.hiddenDone', { count: layout.rest.length })}
              </button>
            )}
            {restShown && (
              <SortableContext items={restRows} strategy={sorting}>
                {restRows.map(renderRow)}
              </SortableContext>
            )}
          </DndContext>
          {outsideAt && <LeaveParentChip at={outsideAt} parentTitle={parentTask.title} host={listRef.current} />}
          {matching && mainRows.length + (restShown ? restRows.length : 0) === 0 && (
            <div className="px-1 text-caption text-text-secondary">{t('task.subtask.noMatches')}</div>
          )}
        </div>
      )}
      {completeTask.isError && (
        <div role="alert" className="mb-1 text-caption text-danger">
          {t('task.subtask.completeFailed', { error: completeTask.error.message })}
        </div>
      )}

      {showInput && (
        <div className="flex items-center gap-2">
          <div className="h-3.5 w-3.5 shrink-0 rounded-control border border-dashed border-border" />
          <input
            ref={inputRef}
            type="text"
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                handleSubmit()
              }
              if (e.key === 'Escape') {
                setNewTitle('')
                inputRef.current?.blur()
              }
            }}
            placeholder={t('task.subtask.addOrFind')}
            aria-describedby={matches.length > 0 ? `subtask-matches-${parentTask.id}` : undefined}
            className="flex-1 bg-transparent text-xs text-text placeholder:text-text-secondary focus:outline-none"
          />
          <Tooltip label={t('task.attach.addExisting')}>
            <button
              ref={existingRef}
              type="button"
              aria-label={t('task.attach.addExistingNamed', { title: parentTask.title })}
              aria-haspopup="dialog"
              aria-expanded={pickingExisting}
              onClick={() => setPickingExisting((open) => !open)}
              className={ACTION_BUTTON}
            >
              <ListPlus className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </Tooltip>
          {pickingExisting && (
            <SubtaskPickerPopover
              anchorRef={existingRef}
              placement="bottom-end"
              mode="child"
              parent={parentTask}
              onPick={(task) => subtaskAttach.attach([task], parentTask)}
              onClose={() => setPickingExisting(false)}
            />
          )}
        </div>
      )}
      {showInput && matches.length > 0 && (
        <ul
          id={`subtask-matches-${parentTask.id}`}
          aria-label={t('task.subtask.matches')}
          data-subtask-matches=""
          className="ml-5 mt-1 flex flex-col gap-0.5"
        >
          {matches.map((st) => (
            <li key={st.id} className="flex min-h-6 items-center gap-2 text-xs">
              <span className={cn('min-w-0 flex-1 truncate', st.done ? 'text-text-secondary line-through' : 'text-text')}>
                {st.title}
              </span>
              {st.done && (
                <button
                  type="button"
                  aria-label={t('task.subtask.untickNamed', { title: st.title })}
                  onClick={() => {
                    uncompleteTask.mutate({ task: st, suppressTopLevelUndo: true })
                    setNewTitle('')
                    inputRef.current?.focus()
                  }}
                  className="flex shrink-0 items-center gap-1 rounded-control px-1.5 py-0.5 text-caption text-accent-blue hover:bg-bg-hover"
                >
                  <RotateCcw className="h-3 w-3" aria-hidden="true" />
                  {t('task.subtask.untick')}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/**
 * Beside the pointer while a subtask is dragged outside the card: a drop there takes it out of the
 * parent. Drawn in the window (or the dialog the card is in), since the card clips what leaves it.
 */
function LeaveParentChip({ at, parentTitle, host }: { at: Point; parentTitle: string; host: HTMLElement | null }) {
  const ref = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState<{ width: number; height: number } | null>(null)
  useEffect(() => {
    const box = ref.current?.getBoundingClientRect()
    if (box && (box.width !== size?.width || box.height !== size?.height)) setSize({ width: box.width, height: box.height })
  })
  const place = besidePointer(at, size, { width: window.innerWidth, height: window.innerHeight })
  return createPortal(
    <div ref={ref} aria-hidden="true" className="pointer-events-none fixed left-0 top-0 z-50" style={{ transform: `translate(${place.x}px, ${place.y}px)` }}>
      <LeaveParentHint parentTitle={parentTitle} />
    </div>,
    host?.closest('dialog') ?? document.body,
  )
}

interface SubtaskRowProps {
  subtask: Task
  /** The row can be dragged: to reorder, or out of the card (section 24.6). */
  canMove: boolean
  /** Dragged outside the card: a drop takes it out of the parent. */
  leaving?: boolean
  /** Which moves the row's menu offers (section 19.4: only where the subtask can go). */
  steps: Record<SubtaskStep, boolean>
  /** Who made it, when it arrived from someone else while the card is open (section 19.5). */
  addedBy?: string
  onStep: (step: SubtaskStep) => void
  onComplete: () => void
  onRename: (draft: string) => void
  onEditingChange: (editing: boolean) => void
  onOpen: () => void
  onDuplicate: () => void
  onDelete: (returnFocusTo: HTMLElement | null) => void
  onDetach: () => void
}

/**
 * One subtask in the open card: complete it, click the title to rename it in place, open it as its
 * own task, or delete it (the buttons at the end, the More button or the right-click menu).
 */
function SubtaskRow({
  subtask: st,
  canMove,
  leaving = false,
  steps,
  addedBy,
  onStep,
  onComplete,
  onRename,
  onEditingChange,
  onOpen,
  onDuplicate,
  onDelete,
  onDetach,
}: SubtaskRowProps) {
  const { t } = useTranslation()
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: st.id, disabled: !canMove })
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(st.title)
  const [menuAt, setMenuAt] = useState<{ x: number; y: number } | null>(null)
  const [menuFromButton, setMenuFromButton] = useState(false)
  const titleRef = useRef<HTMLButtonElement>(null)
  const deleteRef = useRef<HTMLButtonElement>(null)
  const moreRef = useRef<HTMLButtonElement>(null)
  // Enter and Escape end the edit before the input's blur does: the blur must not save again.
  const ended = useRef(false)
  const refocusTitle = useRef(false)
  const editingChange = useRef(onEditingChange)
  editingChange.current = onEditingChange

  useEffect(() => {
    editingChange.current(editing)
    if (!editing && refocusTitle.current) {
      refocusTitle.current = false
      titleRef.current?.focus()
    }
  }, [editing])
  useEffect(() => () => editingChange.current(false), [])

  const startEditing = () => {
    ended.current = false
    setDraft(st.title)
    setEditing(true)
  }

  const endEditing = (save: boolean, refocus: boolean) => {
    if (ended.current) return
    ended.current = true
    refocusTitle.current = refocus
    setEditing(false)
    if (save) onRename(draft)
  }

  // The row's own keys (the menu names them): they act on this subtask, not on the list's selection.
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (editing) return
    const mod = e.ctrlKey || e.metaKey
    let handled = true
    if (e.altKey && e.shiftKey && !mod && e.key === 'ArrowUp') {
      if (steps.up) onStep('up')
    } else if (e.altKey && e.shiftKey && !mod && e.key === 'ArrowDown') {
      if (steps.down) onStep('down')
    } else if (mod && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'd') {
      onDuplicate()
    } else if (!mod && !e.altKey && (e.key === 'Delete' || e.key === 'Backspace')) {
      onDelete(titleRef.current)
    } else {
      handled = false
    }
    if (handled) {
      e.preventDefault()
      e.stopPropagation()
    }
  }

  const closeMenu = () => {
    setMenuAt(null)
    setMenuFromButton(false)
  }

  const menuItems = (
    <>
      <MenuItem icon={<ArrowUpRight />} onSelect={onOpen}>{t('task.subtask.open')}</MenuItem>
      <MenuItem icon={<Pencil />} onSelect={startEditing}>{t('task.subtask.rename')}</MenuItem>
      {(steps.top || steps.up || steps.down || steps.bottom) && <MenuSeparator />}
      {steps.top && <MenuItem icon={<ArrowUpToLine />} onSelect={() => onStep('top')}>{t('task.subtask.moveTop')}</MenuItem>}
      {steps.up && <MenuItem icon={<ArrowUp />} shortcut={hint('Alt+Shift+↑')} onSelect={() => onStep('up')}>{t('task.subtask.moveUp')}</MenuItem>}
      {steps.down && <MenuItem icon={<ArrowDown />} shortcut={hint('Alt+Shift+↓')} onSelect={() => onStep('down')}>{t('task.subtask.moveDown')}</MenuItem>}
      {steps.bottom && <MenuItem icon={<ArrowDownToLine />} onSelect={() => onStep('bottom')}>{t('task.subtask.moveBottom')}</MenuItem>}
      <MenuSeparator />
      <MenuItem icon={<Copy />} shortcut={hint('Mod+D')} onSelect={onDuplicate}>{t('task.subtask.duplicate')}</MenuItem>
      <MenuItem icon={<CornerLeftUp />} onSelect={onDetach}>{t('task.attach.removeFromParent')}</MenuItem>
      <MenuItem icon={<Trash2 />} danger shortcut={hint('Delete')} onSelect={() => onDelete(titleRef.current)}>{t('task.subtask.delete')}</MenuItem>
    </>
  )

  return (
    <div
      ref={setNodeRef}
      data-subtask-row={st.id}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={cn('group/subrow relative flex items-center gap-2', isDragging && 'z-10 rounded-control bg-bg-hover', leaving && 'opacity-50')}
      onKeyDown={onKeyDown}
      onContextMenu={(e) => {
        if (editing) return
        e.preventDefault()
        e.stopPropagation()
        setMenuFromButton(false)
        setMenuAt({ x: e.clientX, y: e.clientY })
      }}
    >
      {canMove && (
        <button
          ref={setActivatorNodeRef}
          type="button"
          {...attributes}
          {...listeners}
          // The keyboard's way is Move up and Move down in the row's menu.
          tabIndex={-1}
          aria-hidden="true"
          className="absolute -left-4 flex h-6 w-4 cursor-grab items-center justify-center text-text-secondary opacity-0 transition-opacity duration-fade-fast active:cursor-grabbing group-hover/subrow:opacity-100"
        >
          <GripVertical className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      )}
      <button
        type="button"
        role="checkbox"
        aria-checked={st.done}
        aria-label={t('task.subtask.completeNamed', { title: st.title })}
        onClick={onComplete}
        // A 24 px target around the 14 px box.
        className="group/sub flex h-6 w-6 shrink-0 items-center justify-center"
      >
        <span
          className={cn(
            'flex h-3.5 w-3.5 items-center justify-center rounded-control border transition-colors',
            st.done
              ? 'border-accent-fill bg-accent-fill'
              : 'border-control-ring group-hover/sub:border-accent-fill'
          )}
        >
          {st.done && (
            <svg className="h-2 w-2 text-on-accent" viewBox="0 0 12 12" fill="none">
              <path d="M2.5 6L5 8.5L9.5 3.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          )}
        </span>
      </button>
      {editing ? (
        <input
          type="text"
          autoFocus
          value={draft}
          aria-label={t('task.subtask.renameNamed', { title: st.title })}
          onChange={(e) => setDraft(e.target.value)}
          onFocus={(e) => e.currentTarget.select()}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              endEditing(true, true)
            }
            if (e.key === 'Escape') {
              // Only the edit ends, not the card.
              e.preventDefault()
              e.stopPropagation()
              endEditing(false, true)
            }
          }}
          onBlur={() => endEditing(true, false)}
          className="min-w-0 flex-1 rounded-control bg-bg-hover px-1 py-0.5 text-xs text-text focus:outline-none"
        />
      ) : (
        <button
          ref={titleRef}
          type="button"
          data-subtask-title={st.id}
          aria-label={t('task.subtask.renameNamed', { title: st.title })}
          onClick={startEditing}
          className={cn(
            'flex min-w-0 flex-1 cursor-text items-baseline gap-2 rounded-control px-1 py-0.5 text-left text-xs text-text hover:bg-bg-hover',
            st.done && 'text-text-secondary'
          )}
        >
          <span className={cn('min-w-0 truncate', st.done && 'line-through')}>{st.title}</span>
          {addedBy && <span data-subtask-added-by="" className="shrink-0 text-caption text-text-secondary">{addedBy}</span>}
        </button>
      )}
      {!editing && (
        // Shown on hover and while the row has keyboard focus.
        <div className="flex shrink-0 items-center opacity-0 transition-opacity duration-fade-fast focus-within:opacity-100 group-hover/subrow:opacity-100">
          <Tooltip label={t('task.subtask.open')}>
            <button type="button" aria-label={t('task.subtask.openNamed', { title: st.title })} onClick={onOpen} className={ACTION_BUTTON}>
              <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </Tooltip>
          <Tooltip label={t('task.subtask.delete')}>
            <button
              ref={deleteRef}
              type="button"
              aria-label={t('task.subtask.deleteNamed', { title: st.title })}
              onClick={() => onDelete(deleteRef.current)}
              className={cn(ACTION_BUTTON, 'hover:text-danger')}
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </Tooltip>
          <Tooltip label={t('task.subtask.more')}>
            <button
              ref={moreRef}
              type="button"
              aria-label={t('task.subtask.moreNamed', { title: st.title })}
              aria-haspopup="menu"
              aria-expanded={menuFromButton}
              onClick={() => {
                setMenuAt(null)
                setMenuFromButton((open) => !open)
              }}
              className={ACTION_BUTTON}
            >
              <MoreHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </Tooltip>
        </div>
      )}
      {menuAt && (
        <Menu anchorPoint={menuAt} label={t('task.subtask.actions')} onClose={closeMenu}>
          {menuItems}
        </Menu>
      )}
      {menuFromButton && !menuAt && (
        <Menu anchorRef={moreRef} placement="bottom-end" label={t('task.subtask.actions')} onClose={closeMenu}>
          {menuItems}
        </Menu>
      )}
    </div>
  )
}
