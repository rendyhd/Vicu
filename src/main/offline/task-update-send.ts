import { isQueueableFailure, type FailureLike } from '../../shared/error-classify'
import type { RepeatPattern } from '../../shared/repeat-pattern'
import type { ApiError, ApiResult } from '../api-result'
import type { CompletedRepeats, CompletedTask, PlainRepeat, RepeatRules } from './completed-repeats'
import { repeatTurnedOff, type TaskUpdatePlan } from './notes-save-step'

// Carries out what `planTaskUpdate` decided, for the task write gate and the replay alike. Pro's
// repeat rule (cross-app semantics 21.13) changes when the server has the completion and never when
// it is queued, so its count goes down once, whichever way the completion travelled. The mobile app
// does the same in `CompletionSender`.

/** What completing a repeating task needs besides the Vikunja client. Without them a completion is sent as it is. */
export interface RepeatServices {
  /** The repeat pattern stored for a task (section 27.4): its completion sends the next dates. */
  repeatPattern?(taskId: number): RepeatPattern | null
  repeatRules?: RepeatRules
  completedRepeats?: CompletedRepeats
}

/** What is known about the earlier sends of one completion. A queued one keeps it. */
export interface SendAttempt {
  /** It may have reached the server without an answer, so the rule still has to follow it. */
  unanswered?: boolean
  /** The rule's end turned this repeat off and the completion did not get through yet. */
  repeatOff?: PlainRepeat
}

export type SentTaskUpdate =
  | { result: ApiResult<unknown>; unsent?: undefined }
  /** Skipping missed dates could not be sent now: the answer shows it already and the caller queues it. */
  | { result: ApiResult<unknown>; unsent: Record<string, unknown>; unsentFailure: ApiError }

const REPEAT_OFF = { repeat_after: 0, repeat_mode: 0 }

/** A failure that does not rule out that the server carried the change out (a timeout, a 500). */
const mayHaveArrived = (failure: FailureLike): boolean => isQueueableFailure(failure, 'change') && !isQueueableFailure(failure, 'create')

const asTask = (data: unknown, id: number): CompletedTask => ({ ...(data && typeof data === 'object' ? data : {}), id })

/**
 * Sends the plan for task `taskId` and does what follows it. `attempt` is updated on the way, also
 * when the send fails, so the caller can keep it with the queued change.
 */
export async function sendTaskUpdate(
  api: { updateTask(id: number, patch: Record<string, unknown>): Promise<ApiResult<unknown>> } & Pick<RepeatServices, 'repeatRules' | 'completedRepeats'>,
  taskId: number,
  plan: Exclude<TaskUpdatePlan, { kind: 'failed' }>,
  attempt: SendAttempt
): Promise<SentTaskUpdate> {
  const { completion, undo } = plan
  if (completion?.turnsRepeatOff) {
    const off = await api.updateTask(taskId, REPEAT_OFF)
    if (off.success || mayHaveArrived(off)) attempt.repeatOff = repeatTurnedOff(completion)
    if (!off.success) return { result: off }
  }

  let result: ApiResult<unknown>
  if (plan.kind === 'send') {
    result = await api.updateTask(taskId, plan.patch)
    if (!result.success) {
      if (completion?.rule && mayHaveArrived(result)) attempt.unanswered = true
      return { result }
    }
    if (plan.notesMerged) result = { ...result, notesMerged: true } as ApiResult<unknown>
  } else {
    result = { success: true, data: plan.task, ...(plan.repeatSkipped ? { repeatSkipped: true as const } : {}) } as ApiResult<unknown>
  }
  if (!result.success) return { result }

  // The server has the change from here on.
  if (undo) {
    if (undo.restoresRule && undo.undo.rule) api.repeatRules?.restore(taskId, undo.undo.rule)
    api.completedRepeats?.forget(taskId)
    // The window must not complete this task again when a later step of its Undo fails.
    return { result: undo.undo.ended ? result : ({ ...result, repeatRestored: true } as ApiResult<unknown>) }
  }
  if (!completion) return { result }

  const ruleUndo = completion.rule && completion.nextRule !== undefined ? api.repeatRules?.apply(taskId, completion.rule, completion.nextRule) ?? null : null
  attempt.unanswered = false
  attempt.repeatOff = undefined
  let answer = asTask(result.data, taskId)
  let unsent: { unsent: Record<string, unknown>; unsentFailure: ApiError } | undefined
  const moves = answer.done === true ? null : completion.catchUp?.(answer)
  if (moves) {
    const moved = await api.updateTask(taskId, moves)
    if (moved.success) {
      answer = asTask(moved.data, taskId)
    } else if (isQueueableFailure(moved, 'change')) {
      unsent = { unsent: moves, unsentFailure: moved }
      answer = { ...answer, ...moves }
    } else {
      console.warn(`[repeat] task ${taskId} could not be moved to the next day to come: ${moved.error}`)
    }
    result = { ...result, data: answer }
  }
  // A skipped completion that was not this device's changed nothing an Undo could put back.
  if (!completion.skipped || ruleUndo) api.completedRepeats?.note(completion.before, answer, ruleUndo)
  return unsent ? { result, ...unsent } : { result }
}
