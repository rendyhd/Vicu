import { canonicalJson } from '../../shared/hidden-tasks'
import { taskPatch } from '../../shared/merge-patches'
import type { RepeatRule } from '../../shared/pro/prefs'
import { repeats, type RepeatTask } from '../../shared/pro/repeat-rule'
import type { RepeatPattern } from '../../shared/repeat-pattern'

// Undo of a completed repeating task. Completing one does not finish it: the server moves its dates
// and reminders to the next occurrence and sends the task back open, so "reopen" has nothing to put
// back. The last occurrence of Pro's repeat rule (cross-app semantics 21.13) does finish it, but the
// repeat, the rule and the set days are gone then. So the main process remembers how each such task
// was, whether its completion was sent at once or from the queue, and a reopen
// (`{ done: false }`) puts that back. The mobile app does the same in `CompletedRepeats`.

/** The fields a completion moves. */
export interface RepeatDates {
  due_date?: string | null
  start_date?: string | null
  end_date?: string | null
  reminders?: unknown[]
}

/** Vikunja's own repeat of a task. */
export interface PlainRepeat {
  repeat_after: number
  repeat_mode: number
}

/** A completion's change to the stored rule (`after` null: it ended) and the set days that went with it. */
export interface RuleUndo {
  before: RepeatRule
  after: RepeatRule | null
  pattern: RepeatPattern | null
}

/** Pro's repeat rules as completing a task reads and changes them (`repeat-rule-store.ts`). */
export interface RepeatRules {
  /** The rule completing this task follows; null without one and while Pro's availability layer is off. */
  of(taskId: number): RepeatRule | null
  /** Stores what a completion that followed `rule` made of it (`null`: it ended). Returns what Undo puts back. */
  apply(taskId: number, rule: RepeatRule, next: RepeatRule | null): RuleUndo
  /** Undo of `apply`. A rule or set days chosen since are kept. */
  restore(taskId: number, undo: RuleUndo): void
}

/** What Undo needs of one completion. Plain JSON: an Undo made offline waits in the queue with it. */
export interface RepeatUndo {
  before: RepeatDates & PlainRepeat
  /** What the completion left; while the task still has these, nobody edited them since. */
  after: RepeatDates
  /** The repeat was turned off because it reached its end: the task is done, and Undo turns it on again. */
  ended: boolean
  rule?: RuleUndo
}

const fieldsOf = (task: RepeatDates): RepeatDates => ({
  due_date: task.due_date ?? null,
  start_date: task.start_date ?? null,
  end_date: task.end_date ?? null,
  reminders: Array.isArray(task.reminders) ? task.reminders : [],
})

export const plainRepeatOf = (task: RepeatTask): PlainRepeat => ({
  repeat_after: task.repeat_after ?? 0,
  repeat_mode: task.repeat_mode ?? 0,
})

const datesPatch = (from: RepeatDates, to: RepeatDates): Record<string, unknown> =>
  taskPatch(fieldsOf(from) as never, fieldsOf(to) as never) as Record<string, unknown>

const sameDates = (a: RepeatDates, b: RepeatDates): boolean => Object.keys(datesPatch(a, b)).length === 0

export type CompletedTask = RepeatTask & RepeatDates & { done?: boolean }

/** How many completions are remembered; an Undo comes seconds later. */
const MAX_REMEMBERED = 200

export class CompletedRepeats {
  private readonly entries = new Map<number, RepeatUndo>()

  /**
   * Remembers a completion that moved the task on, ended its repeat or changed its rule; after any
   * other the task has nothing to put back.
   */
  note(before: CompletedTask, after: CompletedTask, rule: RuleUndo | null): void {
    this.entries.delete(before.id)
    const ended = after.done === true && repeats(before) && !repeats(after)
    const moved = after.done !== true && !sameDates(before, after)
    if (!ended && !moved && !rule) return
    this.entries.set(before.id, {
      before: { ...fieldsOf(before), ...plainRepeatOf(before) },
      after: fieldsOf(after),
      ended,
      ...(rule ? { rule } : {}),
    })
    for (const id of this.entries.keys()) {
      if (this.entries.size <= MAX_REMEMBERED) break
      this.entries.delete(id)
    }
  }

  of(taskId: number): RepeatUndo | null {
    return this.entries.get(taskId) ?? null
  }

  forget(taskId: number): void {
    this.entries.delete(taskId)
  }

  /** Another account signed in: its tasks may have the same ids. */
  clear(): void {
    this.entries.clear()
  }
}

export interface RepeatUndoPlan {
  patch: Record<string, unknown>
  /** The rule and the set days go back too, once the server has the patch. */
  restoresRule: boolean
}

/**
 * The patch that undoes a completion, given the task as it is on the server now. Empty when there
 * is nothing to send.
 *
 * - A task that moved on gets its dates and reminders back while they still are what the completion
 *   left; when one of them was changed since, all of them stay, and the count with them.
 * - A task whose repeat ended is reopened with its repeat, unless it was given another one since.
 * - `done: false` is in it only when the task is done.
 */
export function planRepeatUndo(undo: RepeatUndo, current: CompletedTask): RepeatUndoPlan {
  const reopen = current.done === true ? { done: false } : {}
  if (undo.ended) {
    const repeat: PlainRepeat = { repeat_after: undo.before.repeat_after, repeat_mode: undo.before.repeat_mode }
    if (!repeats(current)) return { patch: { ...reopen, ...repeat }, restoresRule: true }
    return { patch: reopen, restoresRule: canonicalJson(plainRepeatOf(current)) === canonicalJson(repeat) }
  }
  // The dates from before: an earlier attempt of this Undo arrived and its answer did not.
  const ours = sameDates(undo.after, current) || sameDates(undo.before, current)
  return ours ? { patch: { ...datesPatch(current, undo.before), ...reopen }, restoresRule: true } : { patch: reopen, restoresRule: false }
}

const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)

/** A stored plain repeat, or null when it is not one. */
export function readPlainRepeat(value: unknown): PlainRepeat | null {
  if (!isRecord(value) || typeof value.repeat_after !== 'number' || typeof value.repeat_mode !== 'number') return null
  return { repeat_after: value.repeat_after, repeat_mode: value.repeat_mode }
}

/** An Undo read back from the queue file, or null when it is damaged (the change is then a plain reopen). */
export function readRepeatUndo(value: unknown): RepeatUndo | null {
  if (!isRecord(value) || !isRecord(value.before) || !isRecord(value.after)) return null
  const repeat = readPlainRepeat(value.before)
  if (!repeat) return null
  const rule = isRecord(value.rule) && isRecord(value.rule.before) && (value.rule.after === null || isRecord(value.rule.after))
    ? { before: value.rule.before, after: value.rule.after, pattern: isRecord(value.rule.pattern) ? value.rule.pattern : null } as unknown as RuleUndo
    : null
  return {
    before: { ...fieldsOf(value.before), ...repeat },
    after: fieldsOf(value.after),
    ended: value.ended === true,
    ...(rule ? { rule } : {}),
  }
}
