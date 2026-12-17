import { isTimeBlock } from '../../shared/time-blocks'
import { parsedDue } from './due-dates'
import { blockFields, recurrenceToVikunja, type ParseResult } from './task-parser'
import type { Task } from './vikunja-types'
import type { RepeatPattern } from '../../shared/repeat-pattern'

export interface TitleEditShortcutInput {
  task: Pick<Task, 'title' | 'start_date' | 'end_date'>
  parsed: ParseResult
  projects: ReadonlyArray<{ id: number; title: string }>
  pro: boolean
}

export interface TitleEditShortcutResult {
  title: string
  changes: Partial<Task>
  labelNames: string[]
  /** The set days the text names (section 27), null for a plain repeat, undefined when it names no repeat. */
  pattern?: RepeatPattern | null
  /** Known person label id to add when Pro parsed a person phrase (`Jan:` / `$Jan`), or null. */
  personLabelId: number | null
}

/**
 * Turns what the parser read from an existing task's title into the patch to save.
 * Mirrors Android's `applyTaskEditShortcuts` (contract sections 5.5, 21.3, 21.4):
 * - A bare date is date-only; a time block holds the time and replaces any lone start date.
 * - With Pro on, `starts <date>` sets `start_date` unless the task already has (or this edit
 *   makes) a time block (decision 17), `!flag` sets `is_favorite: true`, and a known person
 *   phrase returns its label id so the caller adds it and records the promise in the ledger.
 * Returns null when stripping the tokens leaves an empty title.
 */
export function applyTitleEditShortcuts({
  task,
  parsed,
  projects,
  pro,
}: TitleEditShortcutInput): TitleEditShortcutResult | null {
  const title = parsed.title.trim()
  if (!title) return null

  const changes: Partial<Task> = {}
  if (title !== task.title) changes.title = title

  if (parsed.dueDate) {
    // A parsed time ("tomorrow at 3pm") is kept; a bare date is date-only.
    changes.due_date = parsedDue(parsed.dueDate, parsed.dueHasTime)
    // "at 4pm for 30m" makes a time block, which holds the time.
    Object.assign(changes, blockFields(parsed))
  }
  if (parsed.priority !== null && parsed.priority > 0) {
    changes.priority = parsed.priority
  }
  if (parsed.recurrence) {
    const recurrence = recurrenceToVikunja(parsed.recurrence)
    changes.repeat_after = recurrence.repeat_after
    changes.repeat_mode = recurrence.repeat_mode
  }
  if (parsed.project) {
    const projectName = parsed.project.toLowerCase()
    const project = projects.find((candidate) => candidate.title.toLowerCase() === projectName)
    if (project) changes.project_id = project.id
  }

  let personLabelId: number | null = null
  if (pro) {
    // Decision 17: a time block holds the start already, so a lone start date never overwrites one.
    const nextStart = changes.start_date !== undefined ? changes.start_date : task.start_date
    const nextEnd = changes.end_date !== undefined ? changes.end_date : task.end_date
    if (parsed.start && !parsed.block && !isTimeBlock(nextStart, nextEnd)) {
      changes.start_date = parsed.start.toISOString()
    }
    if (parsed.flag) {
      changes.is_favorite = true
    }
    if (parsed.person && parsed.person.id !== null) {
      personLabelId = parsed.person.id
    }
  }

  return {
    title,
    changes,
    labelNames: parsed.labels,
    ...(parsed.recurrence ? { pattern: parsed.recurrence.pattern ?? null } : {}),
    personLabelId,
  }
}
