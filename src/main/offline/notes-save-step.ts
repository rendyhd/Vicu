import { isUnreachableFailure } from '../../shared/error-classify'
import { toLocalDate } from '../../shared/due-dates'
import { decideNotesSave } from '../../shared/notes-merge'
import type { RepeatRule } from '../../shared/pro/prefs'
import { catchUpPatch, completionPlan, repeats } from '../../shared/pro/repeat-rule'
import { patternCompletion, type RepeatPattern } from '../../shared/repeat-pattern'
import type { ApiError, ApiResult } from '../api-result'
import { plainRepeatOf, planRepeatUndo, type CompletedTask, type PlainRepeat, type RepeatUndo } from './completed-repeats'
import { planRepeatCompletion } from './repeat-completion-step'

// A task update, sent directly (the task write gate) or from the queue (the replay), that may need
// the task read first: the completion of a repeating task (cross-app semantics 7.5,
// repeat-completion-step.ts), which a repeat pattern turns into the next dates (27.4) and which
// Pro's repeat rule may end (21.13); the Undo of one (completed-repeats.ts); and a notes edit that
// carries the description it started from (description format, "Notes changed in two places"). When
// several apply the task is read once. The decisions themselves are in src/shared; this is the part
// both senders share, and task-update-send.ts carries the plan out.

/** What completing a task that repeats does besides the patch. */
export interface CompletionSteps {
  /** The task the completion completes: as read, with the fields of the patch over it. */
  before: CompletedTask
  /** The server has completed this occurrence already: only the rule and catching up are left. */
  skipped: boolean
  /** The repeat has reached its end: it goes off first, then the patch. */
  turnsRepeatOff: boolean
  /** The rule followed, and what becomes of it once the server has the completion (`undefined`: nothing, `null`: removed). */
  rule: RepeatRule | null
  nextRule: RepeatRule | null | undefined
  /** After that, what moves the task the server answers to a day that is not past. */
  catchUp: ((answer: CompletedTask) => Record<string, unknown> | null) | null
}

/** The Undo of a completion: what follows once the server has the patch. */
export interface UndoSteps {
  undo: RepeatUndo
  restoresRule: boolean
}

interface PlanSteps {
  completion?: CompletionSteps
  undo?: UndoSteps
}

export type TaskUpdatePlan =
  /** Send `patch` (the original one, or what is left of it). `notesMerged`: its description holds both versions. */
  | ({ kind: 'send'; patch: Record<string, unknown>; notesMerged?: true } & PlanSteps)
  /** Nothing is left to send: the change counts as done, and `task` (the server's, as just read) is the answer. */
  | ({ kind: 'answer'; task: unknown; repeatSkipped?: true } & PlanSteps)
  /** The task could not be read and the change has to wait: the caller handles this like a failure of the change itself. */
  | { kind: 'failed'; failure: ApiError }

export interface TaskUpdateChecks {
  /** The due date a repeating task's completion completed (see `planRepeatCompletion`). */
  completedDue?: string | null
  /** The description the notes edit started from, as the server stored it. */
  baseDescription?: string
  /** The repeat pattern stored for the task (section 27); it counts only while it applies to the task as read. */
  pattern?: RepeatPattern | null
  /** Pro's repeat rule a completion follows (section 21.13); null while Pro's availability layer is off. */
  rule?: RepeatRule | null
  /**
   * This completion was sent before and may have arrived, so an occurrence that is completed already
   * was completed here, and the rule follows it all the same.
   */
  unanswered?: boolean
  /** An earlier attempt turned this repeat off (the rule's end) and the completion did not get through. */
  repeatOff?: PlainRepeat
  /** With `{ done: false }`: the completion it undoes. */
  undo?: RepeatUndo | null
}

/** Whether a patch with these checks needs the task read before it is sent. */
export function needsRead(patch: Record<string, unknown>, checks: TaskUpdateChecks): boolean {
  return (
    needsRepeatRead(patch, checks.completedDue) ||
    needsCompletionRead(patch, checks) ||
    needsUndoRead(patch, checks.undo) ||
    needsNotesRead(patch, checks.baseDescription)
  )
}

function needsCompletionRead(patch: Record<string, unknown>, checks: TaskUpdateChecks): boolean {
  return (!!checks.pattern || !!checks.rule) && patch.done === true
}

function needsUndoRead(patch: Record<string, unknown>, undo: RepeatUndo | null | undefined): undo is RepeatUndo {
  return !!undo && patch.done === false
}

function needsRepeatRead(patch: Record<string, unknown>, completedDue: string | null | undefined): boolean {
  return completedDue !== undefined && patch.done === true && !('due_date' in patch)
}

function needsNotesRead(patch: Record<string, unknown>, baseDescription: string | undefined): boolean {
  return typeof baseDescription === 'string' && 'description' in patch
}

/** One read, however many steps ask for it. */
function readOnce(read: () => Promise<ApiResult<unknown>>): () => Promise<ApiResult<unknown>> {
  let pending: Promise<ApiResult<unknown>> | null = null
  return () => (pending ??= read())
}

const descriptionOf = (task: unknown): string | null => {
  const value = task && typeof task === 'object' ? (task as { description?: unknown }).description : undefined
  return typeof value === 'string' ? value : null
}

const without = (patch: Record<string, unknown>, ...keys: string[]): Record<string, unknown> =>
  Object.fromEntries(Object.entries(patch).filter(([key]) => !keys.includes(key)))

/**
 * What completing the task as read does: the patch to send and the steps around it. `patch` still
 * completes the task. The dates are counted from the task as it is, with what the patch changes
 * over it (section 27.4).
 */
function planCompletion(
  patch: Record<string, unknown>,
  server: CompletedTask,
  checks: TaskUpdateChecks,
  now: Date
): { patch: Record<string, unknown>; completion: CompletionSteps } {
  const task: CompletedTask = { ...server, ...patch, id: server.id }
  // A task that is done already is not completed again, so its rule stays as it is.
  const rule = server.done === true ? null : (checks.rule ?? null)
  const plan = completionPlan(task, rule, now, checks.pattern)
  const turnsRepeatOff = plan.patches.length > 1
  const completion: CompletionSteps = {
    before: { ...task, ...(repeats(task) ? {} : checks.repeatOff) },
    skipped: false,
    turnsRepeatOff,
    rule,
    // The repeat is gone already (turned off by an earlier attempt, or elsewhere): so is its end.
    nextRule: rule && !repeats(task) ? null : plan.rule,
    catchUp: plan.catchUp && rule ? (answer) => catchUpPatch(answer, toLocalDate(now), rule.until, checks.pattern) : null,
  }
  if (turnsRepeatOff) return { patch: without(patch, 'repeat_after', 'repeat_mode'), completion }
  const dates = server.done === true ? null : patternCompletion(task, checks.pattern, now)
  return { patch: dates ? { ...without(patch, 'done'), ...dates } : patch, completion }
}

/** The steps of a completion that arrived without its answer: the server has it, the rule does not yet. */
function planUnanswered(patch: Record<string, unknown>, server: CompletedTask, checks: TaskUpdateChecks, now: Date): CompletionSteps | undefined {
  const rule = checks.rule
  if (!checks.unanswered || !rule) return undefined
  const task: CompletedTask = { ...server, ...patch, id: server.id, done: false, due_date: checks.completedDue ?? null }
  if (!repeats(server)) {
    return { before: { ...task, ...checks.repeatOff }, skipped: true, turnsRepeatOff: false, rule, nextRule: null, catchUp: null }
  }
  const plan = completionPlan(task, rule, now, checks.pattern)
  return {
    before: task,
    skipped: true,
    turnsRepeatOff: false,
    rule,
    // It moved on, so it was not the last one.
    nextRule: plan.rule ?? undefined,
    catchUp: plan.catchUp ? (answer) => catchUpPatch(answer, toLocalDate(now), rule.until, checks.pattern) : null,
  }
}

/**
 * What to send for `patch`. Without a check that applies, it is sent as it is and nothing is read.
 * A notes edit whose read fails because the server cannot be reached waits (`failed`); any other
 * failed read sends the edit as it is, and the send's own answer decides.
 */
export async function planTaskUpdate(
  patch: Record<string, unknown>,
  checks: TaskUpdateChecks,
  read: () => Promise<ApiResult<unknown>>,
  now: Date = new Date()
): Promise<TaskUpdatePlan> {
  const readTask = readOnce(read)
  const steps: PlanSteps = {}

  const repeat = await planRepeatCompletion(patch, checks.completedDue, readTask)
  if (repeat.kind === 'failed') return { kind: 'failed', failure: repeat.failure }
  /** The completion was left out because another device completed that occurrence. */
  const repeatDropped = repeat.kind === 'skip' || repeat.patch !== patch

  let current = repeat.kind === 'skip' ? {} : repeat.patch
  if (needsRead(patch, { ...checks, baseDescription: undefined })) {
    const task = await readTask()
    if (!task.success) return { kind: 'failed', failure: task }
    const server = (task.data && typeof task.data === 'object' ? task.data : {}) as CompletedTask
    if (repeatDropped) {
      steps.completion = planUnanswered(current, server, checks, now)
    } else if (current.done === true) {
      const planned = planCompletion(current, server, checks, now)
      current = planned.patch
      steps.completion = planned.completion
    } else if (needsUndoRead(current, checks.undo)) {
      const planned = planRepeatUndo(checks.undo, server)
      const edits = without(current, 'done')
      // What the user changed after the Undo wins, a repeat chosen since included.
      current = { ...planned.patch, ...edits }
      steps.undo = { undo: checks.undo, restoresRule: planned.restoresRule && !('repeat_after' in edits || 'repeat_mode' in edits) }
    }
  }

  const answer = (task: unknown): TaskUpdatePlan => ({ kind: 'answer', task, ...(repeatDropped ? { repeatSkipped: true as const } : {}), ...steps })
  const send = (out: Record<string, unknown>): TaskUpdatePlan => ({ kind: 'send', patch: out, ...steps })

  if (!needsNotesRead(current, checks.baseDescription)) {
    if (Object.keys(current).length > 0 || current === patch) return send(current)
    const task = await readTask()
    return task.success ? answer(task.data) : { kind: 'failed', failure: task }
  }

  const task = await readTask()
  if (!task.success) {
    return isUnreachableFailure(task) ? { kind: 'failed', failure: task } : send(current)
  }
  const local = current.description
  const decision = decideNotesSave(checks.baseDescription, typeof local === 'string' ? local : null, descriptionOf(task.data))
  if (decision.action === 'send') return send(current)
  if (decision.action === 'merge') return { ...send({ ...current, description: decision.description }), notesMerged: true } as TaskUpdatePlan

  const rest = without(current, 'description')
  return Object.keys(rest).length > 0 ? send(rest) : answer(task.data)
}

/** The repeat a completion's end turned off, for the Undo and for a second attempt. */
export const repeatTurnedOff = (completion: CompletionSteps): PlainRepeat => plainRepeatOf(completion.before)
