import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type RefObject } from 'react'
import { useTranslation } from 'react-i18next'
import { useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, Check, Plus, Search, X } from 'lucide-react'
import { cn } from '@/lib/cn'
import { useTasks } from '@/hooks/use-tasks'
import { OPEN_TASKS_PARAMS, useAvailability } from '@/hooks/use-availability'
import { useProjects } from '@/hooks/use-projects'
import { useOpenTask } from '@/hooks/use-open-task'
import { useTaskDone } from '@/hooks/use-task-done'
import { useTaskRelations } from '@/hooks/use-task-relations'
import { cachedTasks } from '@/hooks/use-subtask-attach'
import { hasVicuMetadataMarker } from '@/lib/metadata-tasks'
import { formatDueDate, isNullDate } from '@/lib/date-utils'
import { useDateFormat } from '@/hooks/use-date-format'
import type { Task } from '@/lib/vikunja-types'
import type { TranslationKey } from '../../../shared/i18n'
import { PICKABLE_KINDS, RELATION_KINDS, relationGroups, relationRefusal, type RelationRefusal } from '../../../shared/relation-picking'
import { Popover, type PopoverCloseReason } from '../overlay/Popover'
import { Tooltip } from '../overlay/Tooltip'
import { DueDateContextProvider, TaskDueBadge } from './TaskDueBadge'

const K = RELATION_KINDS
const LIMIT = 30

/** The name of a kind; a kind this version does not know is shown as it is. */
const KIND_NAMES: Record<string, TranslationKey> = {
  [K.BLOCKED]: 'task.relations.kind.blocked',
  [K.BLOCKING]: 'task.relations.kind.blocking',
  [K.RELATED]: 'task.relations.kind.related',
  [K.PRECEDES]: 'task.relations.kind.precedes',
  [K.FOLLOWS]: 'task.relations.kind.follows',
  [K.DUPLICATEOF]: 'task.relations.kind.duplicateof',
  [K.DUPLICATES]: 'task.relations.kind.duplicates',
  [K.PARENTTASK]: 'task.relations.kind.parenttask',
  [K.COPIEDFROM]: 'task.relations.kind.copiedfrom',
  [K.COPIEDTO]: 'task.relations.kind.copiedto',
}

/** What the + after a kind's heading adds. */
const ADD_NAMES: Record<string, TranslationKey> = {
  [K.BLOCKED]: 'task.relations.add.blocked',
  [K.BLOCKING]: 'task.relations.add.blocking',
  [K.RELATED]: 'task.relations.add.related',
  [K.PRECEDES]: 'task.relations.add.precedes',
  [K.FOLLOWS]: 'task.relations.add.follows',
  [K.DUPLICATEOF]: 'task.relations.add.duplicateof',
  [K.DUPLICATES]: 'task.relations.add.duplicates',
}

/** What picking a task does, with {{title}} the task being edited. */
const SAYS: Record<string, TranslationKey> = {
  [K.BLOCKED]: 'task.relations.says.blocked',
  [K.BLOCKING]: 'task.relations.says.blocking',
  [K.RELATED]: 'task.relations.says.related',
  [K.PRECEDES]: 'task.relations.says.precedes',
  [K.FOLLOWS]: 'task.relations.says.follows',
  [K.DUPLICATEOF]: 'task.relations.says.duplicateof',
  [K.DUPLICATES]: 'task.relations.says.duplicates',
}

function useKindName() {
  const { t } = useTranslation()
  return (kind: string) => (KIND_NAMES[kind] ? t(KIND_NAMES[kind]) : kind)
}

/** The groups the card lists: Blocked by is left out while Pro's After chip holds it. */
export function useRelationGroups(task: Task) {
  const { on: availabilityOn } = useAvailability()
  return useMemo(
    () => relationGroups(task.related_tasks as Record<string, Task[]> | null | undefined, availabilityOn ? new Set([K.BLOCKED]) : new Set()),
    [task.related_tasks, availabilityOn],
  )
}

/**
 * The card's relations (cross-app semantics 3.10): by kind, each kind with a + that opens Add relation
 * on it, each task with whether it is done, its project when it is another one, its date, a click that
 * opens it and an X that removes the relation.
 */
export function TaskRelationsSection({ task }: { task: Task }) {
  const { t } = useTranslation()
  const kindName = useKindName()
  const groups = useRelationGroups(task)
  const relations = useTaskRelations()
  const openTask = useOpenTask()
  const { doneOf } = useTaskDone()
  const { data: projects } = useProjects()
  const [adding, setAdding] = useState<string | null>(null)
  const addRefs = useRef(new Map<string, HTMLButtonElement | null>())
  const anchor = useMemo<RefObject<HTMLElement | null>>(() => ({ get current() { return adding ? addRefs.current.get(adding) ?? null : null } }), [adding])
  if (groups.length === 0) return null
  const projectTitle = (id: number) => projects?.flat.find((project) => project.id === id)?.title ?? null

  return (
    <div className="col-start-2 mt-2" data-task-relations>
      {groups.map(({ kind, tasks }) => (
        <section key={kind} aria-label={kindName(kind)}>
          <div className="flex h-6 items-center justify-between pl-1.5 pr-0.5">
            <div role="heading" aria-level={4} className="text-caption font-semibold text-text-secondary">{kindName(kind)}</div>
            {PICKABLE_KINDS.includes(kind) && (
              <Tooltip label={t(ADD_NAMES[kind])}>
                <button
                  ref={(node) => { addRefs.current.set(kind, node) }}
                  type="button"
                  aria-label={t(ADD_NAMES[kind])}
                  aria-haspopup="dialog"
                  aria-expanded={adding === kind}
                  data-relation-add={kind}
                  onClick={() => setAdding((open) => (open === kind ? null : kind))}
                  className="grid h-5 w-5 place-items-center rounded-control text-text-secondary hover:bg-bg-hover hover:text-text"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden />
                </button>
              </Tooltip>
            )}
          </div>
          <ul>
            {tasks.map((related) => {
              const done = doneOf(related.id) ?? related.done === true
              const other = related.project_id && related.project_id !== task.project_id ? projectTitle(related.project_id) : null
              return (
                <li key={related.id} className="group flex h-7 items-center gap-2 rounded-control pl-1.5 pr-0.5 hover:bg-bg-hover" data-relation-row={`${kind}:${related.id}`}>
                  <span aria-hidden className="grid shrink-0 place-items-center">
                    {done ? (
                      <span className="grid h-3.5 w-3.5 place-items-center rounded-full bg-text-secondary"><Check className="h-2.5 w-2.5 text-on-accent dark:text-bg-page" strokeWidth={3} /></span>
                    ) : (
                      <span className="h-3.5 w-3.5 rounded-full border border-control-ring" />
                    )}
                  </span>
                  <button
                    type="button"
                    onClick={() => openTask(related.id)}
                    aria-label={t(done ? 'task.relations.openDone' : 'task.relations.openOpen', { title: related.title })}
                    className={cn('min-w-0 shrink truncate text-left text-task-title text-text hover:underline', done && 'text-text-secondary line-through')}
                  >
                    {related.title}
                  </button>
                  {other && <span className="shrink-0 truncate text-caption text-text-secondary">{other}</span>}
                  <span className="flex-1" />
                  {!done && !isNullDate(related.due_date) && (
                    <DueDateContextProvider value="chip">
                      <TaskDueBadge dueDate={related.due_date} className="px-0 py-0" />
                    </DueDateContextProvider>
                  )}
                  {kind !== K.PARENTTASK && (
                    <Tooltip label={t('task.relations.remove', { title: related.title })}>
                      <button
                        type="button"
                        aria-label={t('task.relations.remove', { title: related.title })}
                        onClick={() => relations.remove(task, related, kind)}
                        className="grid h-5 w-5 shrink-0 place-items-center rounded-control text-text-secondary opacity-0 hover:bg-bg-selected hover:text-text focus-visible:opacity-100 group-hover:opacity-100"
                      >
                        <X className="h-3 w-3" aria-hidden />
                      </button>
                    </Tooltip>
                  )}
                </li>
              )
            })}
          </ul>
        </section>
      ))}
      {adding && <RelationAddPopover anchorRef={anchor} task={task} initialKind={adding} onClose={() => setAdding(null)} />}
    </div>
  )
}

/** Why a candidate cannot be picked, in words. */
function refusalText(t: (key: TranslationKey, options?: Record<string, unknown>) => string, refusal: RelationRefusal, kind: string, title: string): string {
  if (refusal === 'loop') return t(kind === K.BLOCKED ? 'task.relations.loopBlocked' : 'task.relations.loopBlocking')
  if (kind === K.BLOCKED) return t('task.relations.alreadyBlocks', { title })
  if (kind === K.BLOCKING) return t('task.relations.alreadyWaits', { title })
  return t('task.relations.alreadyAdded')
}

/**
 * Add relation: the kind (Blocked by unless `initialKind` says otherwise), a sentence saying which way
 * it goes, then a task: the open tasks of the task's project before anything is typed, else the tasks
 * that match in every project. A task that already has the relation, or would close a loop, is listed
 * but cannot be picked. Enter adds, the arrows move, Escape closes.
 */
export function RelationAddPopover({ anchorRef, task, initialKind = K.BLOCKED, placement = 'bottom-start', onClose }: {
  anchorRef: RefObject<HTMLElement | null>
  task: Task
  initialKind?: string
  placement?: 'bottom-start' | 'bottom-end' | 'right-start'
  onClose: (reason?: PopoverCloseReason) => void
}) {
  const { t } = useTranslation()
  const kindName = useKindName()
  const qc = useQueryClient()
  const fmt = useDateFormat()
  const relations = useTaskRelations()
  const { doneOf } = useTaskDone()
  const { data: open = [] } = useTasks(OPEN_TASKS_PARAMS)
  const { data: projects } = useProjects()
  const [kind, setKind] = useState(PICKABLE_KINDS.includes(initialKind) ? initialKind : K.BLOCKED)
  const [search, setSearch] = useState('')
  const [active, setActive] = useState(0)
  const listRef = useRef<HTMLUListElement>(null)
  const activeProjectIds = useMemo(() => new Set((projects?.flat ?? []).map((project) => project.id)), [projects?.flat])
  const projectTitle = (id: number) => projects?.flat.find((project) => project.id === id)?.title ?? ''
  const queuedKind = kind === K.BLOCKED || kind === K.BLOCKING

  const candidates = useMemo(() => {
    const query = search.trim().toLowerCase()
    const byId = new Map<number, Task>()
    for (const candidate of [...open, ...(query ? cachedTasks(qc) : [])]) {
      if (candidate.id === task.id || byId.has(candidate.id) || hasVicuMetadataMarker(candidate.description)) continue
      if (activeProjectIds.size > 0 && !activeProjectIds.has(candidate.project_id)) continue
      if (query ? !candidate.title.toLowerCase().includes(query) : candidate.project_id !== task.project_id || candidate.done) continue
      byId.set(candidate.id, candidate)
    }
    // The task's own project first, then open before done; the list keeps its order otherwise.
    return [...byId.values()]
      .sort((a, b) => Number(a.project_id !== task.project_id) - Number(b.project_id !== task.project_id) || Number(!!a.done) - Number(!!b.done))
      .slice(0, LIMIT)
  }, [open, qc, search, task.id, task.project_id, activeProjectIds])

  const offlineRefused = (candidate: Task) => !queuedKind && (task.id < 0 || candidate.id < 0)
  const pickable = candidates.filter((candidate) => relationRefusal(task, candidate.id, kind) === null && !offlineRefused(candidate))
  const activeTask = pickable[Math.min(active, pickable.length - 1)]

  useEffect(() => {
    if (!activeTask) return
    const item = listRef.current?.querySelector<HTMLElement>(`[data-relation-candidate="${activeTask.id}"]`)
    item?.scrollIntoView({ block: 'nearest' })
  }, [activeTask?.id])

  const pick = (candidate: Task) => {
    relations.add(task, candidate, kind)
    onClose()
  }

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      setActive((index) => Math.max(0, Math.min(pickable.length - 1, index + (event.key === 'ArrowDown' ? 1 : -1))))
    } else if (event.key === 'Enter' && activeTask) {
      event.preventDefault()
      pick(activeTask)
    }
  }

  const listId = `relation-results-${task.id}`
  const empty = search.trim() ? t('task.relations.noMatches') : t('task.relations.noTasks')

  return (
    <Popover anchorRef={anchorRef} onClose={onClose} placement={placement} label={t('task.relations.addRelation')} role="dialog" className="w-[360px] p-3" initialFocus="input">
      <div className="flex flex-wrap gap-1.5" role="group" aria-label={t('task.relations.kindLabel')}>
        {PICKABLE_KINDS.map((option) => (
          <button
            key={option}
            type="button"
            aria-pressed={option === kind}
            data-relation-kind={option}
            onClick={() => { setKind(option); setActive(0) }}
            className={cn(
              'inline-flex h-6 items-center gap-1 rounded-chip border px-2.5 text-meta',
              option === kind ? 'border-accent-blue bg-accent-blue/12 font-medium text-accent-blue' : 'border-border text-text hover:bg-bg-hover',
            )}
          >
            {option === kind && <Check className="h-3 w-3" aria-hidden />}
            {kindName(option)}
          </button>
        ))}
      </div>
      <p className="my-2 text-meta text-text-secondary" data-relation-says={kind}>{t(SAYS[kind], { title: task.title })}</p>
      <label className="flex h-8 items-center gap-2 rounded-control border border-border px-2 focus-within:border-accent-blue">
        <Search className="h-3.5 w-3.5 text-text-secondary" aria-hidden />
        <input
          type="search"
          value={search}
          onChange={(event) => { setSearch(event.target.value); setActive(0) }}
          onKeyDown={onKeyDown}
          role="combobox"
          aria-expanded
          aria-controls={listId}
          aria-activedescendant={activeTask ? `${listId}-${activeTask.id}` : undefined}
          aria-label={t('task.relations.search')}
          placeholder={t('task.relations.search')}
          className="min-w-0 flex-1 bg-transparent text-task-title text-text outline-none"
        />
      </label>
      {!search.trim() && candidates.length > 0 && (
        <p className="mt-2 px-1 text-caption font-semibold text-text-secondary">{t('task.relations.openIn', { project: projectTitle(task.project_id) })}</p>
      )}
      {candidates.length > 0 ? (
        <ul ref={listRef} id={listId} role="listbox" aria-label={t('task.relations.tasks')} className="mt-1 max-h-64 overflow-y-auto">
          {candidates.map((candidate) => {
            const refusal = relationRefusal(task, candidate.id, kind)
            const needsSync = !refusal && offlineRefused(candidate)
            const disabled = refusal !== null || needsSync
            const done = doneOf(candidate.id) ?? candidate.done === true
            const due = !done && !isNullDate(candidate.due_date) ? formatDueDate(candidate.due_date, new Date(), fmt, 'chip') : null
            const sub = refusal
              ? refusalText(t, refusal, kind, task.title)
              : needsSync
                ? t('task.relations.offlineNeedsSync')
                : [projectTitle(candidate.project_id), due, done ? t('task.relations.done') : null].filter(Boolean).join(' · ')
            const isActive = activeTask?.id === candidate.id
            return (
              <li
                key={candidate.id}
                id={`${listId}-${candidate.id}`}
                role="option"
                aria-selected={isActive}
                aria-disabled={disabled || undefined}
                data-relation-candidate={candidate.id}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => { if (!disabled) pick(candidate) }}
                onMouseEnter={() => { if (!disabled) setActive(pickable.indexOf(candidate)) }}
                className={cn(
                  'flex min-h-[42px] items-center gap-2.5 rounded-control px-2',
                  disabled ? 'cursor-default opacity-60' : 'cursor-pointer',
                  isActive && 'bg-bg-selected',
                )}
              >
                <span aria-hidden className="grid shrink-0 place-items-center">
                  {done ? (
                    <span className="grid h-3.5 w-3.5 place-items-center rounded-full bg-text-secondary">
                      <Check className="h-2.5 w-2.5 text-on-accent dark:text-bg-page" strokeWidth={3} />
                    </span>
                  ) : (
                    <span className="h-3.5 w-3.5 rounded-full border border-control-ring" />
                  )}
                </span>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className={cn('truncate text-task-title text-text', done && 'text-text-secondary line-through')}>{candidate.title}</span>
                  {sub && (
                    <span className={cn('flex items-center gap-1 truncate text-caption text-text-secondary', refusal === 'loop' && 'text-status-today')}>
                      {refusal === 'loop' && <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden />}
                      {sub}
                    </span>
                  )}
                </span>
                {refusal === 'already' && <Check className="h-3.5 w-3.5 shrink-0 text-text-secondary" aria-hidden />}
              </li>
            )
          })}
        </ul>
      ) : (
        <p className="mt-2 px-1 text-caption text-text-secondary">{empty}</p>
      )}
      <p className="mt-1.5 border-t border-border pt-2 text-caption text-text-secondary">{t('task.relations.keys')}</p>
    </Popover>
  )
}
