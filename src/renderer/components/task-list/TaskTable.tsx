import { locationReminderWords } from '@/lib/rule-words'
import { useMemo, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react'
import { ArrowDown, ArrowUp, Ban, Flag, RotateCcw } from 'lucide-react'
import { cn } from '@/lib/cn'
import { Tooltip } from '@/components/overlay/Tooltip'
import { useProjects } from '@/hooks/use-projects'
import { useProLedger } from '@/hooks/use-pro-ledger'
import { useDateFormat } from '@/hooks/use-date-format'
import { useLocationReminders } from '@/hooks/use-location-reminders'
import { useTaskDone } from '@/hooks/use-task-done'
import { useSelectionStore } from '@/stores/selection-store'
import { formatLength } from '@/lib/planner-timeline'
import { nextSortKeys, sortTable, type TableColumn, type TableSortKey, type TableValue } from '@/lib/pro/table-sort'
import type { Task } from '@/lib/vikunja-types'
import { isNoDueDate, localDateOf } from '../../../shared/due-dates'
import { estimateOf } from '../../../shared/pro/ledger'
import { startDayOf } from '../../../shared/pro/start-dates'
import { formatDateDisplay, formatWeekdayDate } from '../../../shared/date-display'
import { earliestReminderMs } from '../../../shared/custom-list-sort'
import { USUAL_TABLE_COLUMNS, type TableColumnKey } from '../../../shared/pro/list-conditions'
import { openBlockers } from '../../../shared/blocked-tasks'
import { useTranslation } from 'react-i18next'
import type { TranslationKey } from '../../../shared/i18n'

export const TABLE_HEADERS: Record<TableColumn, TranslationKey> = {
  title: 'task.table.task',
  project: 'task.table.project',
  blocked: 'task.table.blocked',
  due: 'task.table.due',
  start: 'task.table.start',
  reminder: 'task.table.reminder',
  estimate: 'task.table.estimate',
  priority: 'task.priority.label',
  flag: 'task.table.flag',
}

const PRIORITY: ReadonlyArray<TranslationKey | ''> = ['', 'task.priority.low', 'task.priority.medium', 'task.priority.high', 'task.priority.urgent', 'task.priority.doNow']

/**
 * The task table (plan 7.7.2): a list's tasks in sortable columns. Columns sort in the order their
 * headers were clicked (a click turns one around, the next takes it out), and Reset sort clears it. Rows select like list rows (click, Mod-click, Shift-click,
 * Space), so the selection bar and its inspector work here; Enter or a double-click opens the task in
 * the list. `columns` are the ones the list chose after the title (`table_columns`, section 3.8).
 */
export function TaskTable({ tasks, onOpen, columns = USUAL_TABLE_COLUMNS }: {
  tasks: readonly Task[]
  onOpen: (task: Task) => void
  columns?: readonly TableColumnKey[]
}) {
  const { t } = useTranslation()
  const shownColumns: TableColumn[] = useMemo(() => ['title', ...columns], [columns])
  const [chosenKeys, setKeys] = useState<TableSortKey[]>([])
  // A column taken away no longer sorts the table.
  const keys = useMemo(() => chosenKeys.filter((key) => shownColumns.includes(key.column)), [chosenKeys, shownColumns])
  const { reminderFor } = useLocationReminders()
  const { data: projects } = useProjects()
  const { ledger } = useProLedger()
  const fmt = useDateFormat()
  const selected = useSelectionStore((s) => s.selectedTaskIds)
  const anchor = useRef<number | null>(null)
  const [focused, setFocused] = useState<number | null>(null)
  const body = useRef<HTMLTableSectionElement>(null)
  const projectTitle = useMemo(() => new Map((projects?.flat ?? []).map((project) => [project.id, project.title])), [projects?.flat])
  const { doneOf, titleOf } = useTaskDone()
  // Blocked by (section 3.8): the open blockers' titles, the window's own copy first.
  const blockersOf = (task: Task): string[] =>
    openBlockers(task, doneOf).map((entry) => titleOf(entry.id) ?? entry.title ?? `#${entry.id}`)

  const valueOf = (task: Task, column: TableColumn): TableValue => {
    switch (column) {
      case 'title': return task.title
      case 'project': return projectTitle.get(task.project_id) ?? null
      // Sorts by how many open tasks it waits on; none last.
      case 'blocked': { const count = blockersOf(task).length; return count > 0 ? count : null }
      case 'due': return isNoDueDate(task.due_date) ? null : localDateOf(task.due_date)
      case 'start': return startDayOf(task)
      case 'reminder': return earliestReminderMs(task)
      case 'estimate': return estimateOf(ledger, task.id)
      case 'priority': return task.priority ? task.priority : null
      case 'flag': return task.is_favorite ? 1 : null
    }
  }
  const rows = useMemo(() => sortTable(tasks, keys, valueOf), [tasks, keys, ledger, projectTitle, doneOf, titleOf])

  const show = (task: Task, column: TableColumn): string => {
    const value = valueOf(task, column)
    if (value === null) {
      // A reminder at a place has no time: the column names the place.
      const place = column === 'reminder' ? reminderFor(task.id) : null
      return place ? locationReminderWords(place.trigger, place.placeName) : ''
    }
    switch (column) {
      case 'due':
      case 'start': return formatWeekdayDate(new Date(`${value}T12:00:00`), new Date(), fmt)
      case 'reminder': return formatDateDisplay('row', new Date(value as number), new Date(), false, fmt)
      case 'estimate': return formatLength(value as number)
      case 'priority': { const key = PRIORITY[value as number]; return key ? t(key) : String(value) }
      case 'flag': return ''
      default: return String(value)
    }
  }

  const select = (task: Task, event: MouseEvent | KeyboardEvent) => {
    const store = useSelectionStore.getState()
    const mod = window.api.platform === 'darwin' ? event.metaKey : event.ctrlKey
    if (event.shiftKey && anchor.current !== null) {
      const ids = rows.map((row) => row.id)
      const from = ids.indexOf(anchor.current)
      const to = ids.indexOf(task.id)
      if (from >= 0 && to >= 0) store.setSelectedRange(ids.slice(Math.min(from, to), Math.max(from, to) + 1))
      return
    }
    anchor.current = task.id
    if (mod || event.type === 'keydown') store.toggleSelected(task.id)
    else store.selectOnly(task.id)
  }

  const focusRow = (id: number) => {
    setFocused(id)
    requestAnimationFrame(() => body.current?.querySelector<HTMLElement>(`[data-table-task-id="${id}"]`)?.focus())
  }

  const onKeyDown = (task: Task, index: number) => (event: KeyboardEvent<HTMLTableRowElement>) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      const next = rows[index + (event.key === 'ArrowDown' ? 1 : -1)]
      if (next) {
        if (event.shiftKey) select(next, event)
        focusRow(next.id)
      }
    } else if (event.key === ' ') {
      event.preventDefault()
      select(task, event)
    } else if (event.key === 'Enter') {
      event.preventDefault()
      onOpen(task)
    }
  }

  const sortOf = (column: TableColumn) => {
    const index = keys.findIndex((key) => key.column === column)
    return index < 0 ? null : { index, desc: keys[index].desc }
  }

  return (
    <div className="overflow-x-auto px-4 pb-4" data-task-table>
      <table role="grid" aria-label={t('task.table.tasks')} aria-multiselectable="true" className="w-full border-collapse text-meta">
        <thead>
          <tr className="border-b border-border text-left text-text-secondary">
            {shownColumns.map((column) => {
              const sort = sortOf(column)
              return (
                <th key={column} scope="col" aria-sort={sort?.index === 0 ? (sort.desc ? 'descending' : 'ascending') : 'none'} className={cn('py-1.5 pr-3 font-medium', column === 'title' && 'w-full')}>
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      className="inline-flex items-center gap-1 whitespace-nowrap rounded-control px-1 hover:bg-bg-hover hover:text-text"
                      title={t('task.table.sortTipInOrder')}
                      data-sort-column={column}
                      onClick={() => setKeys(nextSortKeys(keys, column))}
                    >
                      {t(TABLE_HEADERS[column])}
                      {sort && (sort.desc ? <ArrowDown className="h-3 w-3" aria-hidden /> : <ArrowUp className="h-3 w-3" aria-hidden />)}
                      {sort && keys.length > 1 && (
                        <span className="text-caption" data-sort-place aria-label={t('task.table.sortPlace', { n: sort.index + 1 })}>{sort.index + 1}</span>
                      )}
                    </button>
                    {column === 'title' && keys.length > 0 && (
                      <Tooltip label={t('task.table.resetSort')}>
                        <button
                          type="button"
                          aria-label={t('task.table.resetSort')}
                          data-reset-sort
                          onClick={() => setKeys([])}
                          className="rounded-control p-1 text-text-secondary hover:bg-bg-hover hover:text-text"
                        >
                          <RotateCcw className="h-3 w-3" aria-hidden />
                        </button>
                      </Tooltip>
                    )}
                  </div>
                </th>
              )
            })}
          </tr>
        </thead>
        <tbody ref={body}>
          {rows.map((task, index) => {
            const isSelected = selected.has(task.id)
            return (
              <tr
                key={task.id}
                data-table-task-id={task.id}
                aria-selected={isSelected}
                tabIndex={(focused ?? rows[0]?.id) === task.id ? 0 : -1}
                onFocus={() => setFocused(task.id)}
                onClick={(event) => select(task, event)}
                onDoubleClick={() => onOpen(task)}
                onKeyDown={onKeyDown(task, index)}
                className={cn('cursor-default border-b border-border text-text', isSelected ? 'bg-bg-selected' : 'hover:bg-bg-hover', task.done && 'text-text-secondary line-through')}
              >
                {shownColumns.map((column) => (
                  <td key={column} className={cn('py-1.5 pr-3', column === 'title' ? 'max-w-0 truncate' : 'whitespace-nowrap text-text-secondary')}>
                    {column === 'flag'
                      ? task.is_favorite && <Flag role="img" aria-label={t('task.row.flagged')} className="h-3 w-3 fill-accent-orange text-accent-orange" />
                      : column === 'blocked'
                        ? <BlockedCell titles={task.done ? [] : blockersOf(task)} />
                        : show(task, column)}
                  </td>
                ))}
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

/** The first open blocker and "+N" for the rest (section 3.8); the name says them all. */
function BlockedCell({ titles }: { titles: readonly string[] }) {
  const { t } = useTranslation()
  if (titles.length === 0) return null
  const more = titles.length - 1
  const label = more > 0
    ? t('task.table.blockedCellMore', { title: titles[0], count: more })
    : t('task.table.blockedCellOne', { title: titles[0] })
  return (
    <span role="img" aria-label={label} className="inline-flex max-w-[168px] items-center gap-1" data-blocked-cell={titles.length}>
      <Ban className="h-3 w-3 shrink-0" aria-hidden />
      <span aria-hidden className="min-w-0 truncate text-text">{titles[0]}</span>
      {more > 0 && <span aria-hidden className="shrink-0">+{more}</span>}
    </span>
  )
}
