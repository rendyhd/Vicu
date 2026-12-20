import { isQueueableFailure, isUnreachableFailure } from '../../shared/error-classify'
import { oneWriterAtATime } from '@host/serial'
import type { QueuedWriteReply, TaskWriteOptions } from '../../shared/offline-queue-types'
import type { ApiError, ApiResult, ApiSuccess } from '../api-result'
import type { WriteQueue } from '../handlers/write-queue'
import { needsRead, planTaskUpdate, type TaskUpdateChecks } from './notes-save-step'
import { sendTaskUpdate, type RepeatServices, type SendAttempt } from './task-update-send'
import { t } from '../../shared/i18n'

// The one place where a change to an existing task decides between "send it now" and "queue it".
//
// The queue replays in order and a replay sends each action's patch as it was written. If a newer
// change were sent straight to the server while an older one for the same task still waits in the
// queue, the replay would later send the older one on top of it and the user's last edit would be
// lost (the title ends up as EDIT1 although EDIT2 was typed last). So:
//
//   - while the queue holds anything for a task, a new change to that task goes into the queue as
//     well, where it folds into what is there (the newest value of a field wins);
//   - changes to one task are handled one at a time, so a request that is still in flight cannot be
//     overtaken by the next change and then queued behind it after it fails;
//   - a change that could not reach the server is queued here, not by the caller, so nothing can
//     slip in between the failure and the enqueue.
//
// Every IPC handler and Quick View action that changes an existing task goes through `writeTask`.
// The replay itself talks to the Vikunja client directly: it is the queue's own sender.

/** One change to one existing task: how to send it, and how to put it in the queue. */
export interface TaskWriteSpec {
  taskId: number
  send(): Promise<ApiResult<unknown>>
  enqueue(): Promise<unknown>
  /**
   * 'create' for a write that is not idempotent (a new comment): it is queued only when the request
   * provably never reached the server, as for a task create. Default 'change'.
   */
  kind?: 'change' | 'create'
  /**
   * Run before sending, inside the task's turn: it may answer without sending (the server already
   * has the change), send something else, or fail like the change would (a repeating task's
   * completion reads the task first, cross-app semantics 7.5).
   */
  beforeSend?: () => Promise<BeforeSend>
  /** Run after the server took the change, with whether the caller can live with a queued change. */
  afterSent?: (canQueue: boolean) => Promise<void>
  /** Run when the change was refused and is not queued: takes back what its first half did. */
  afterRefused?: () => Promise<void>
}

export type BeforeSend =
  /** Send; `send` replaces the spec's own request when given. */
  | { kind: 'send'; send?: () => Promise<ApiResult<unknown>> }
  /** Nothing to send: this is the answer. */
  | { kind: 'answer'; result: ApiSuccess<unknown> }
  /** Could not decide: handled like a failure of the change (queued when the server cannot be reached). */
  | { kind: 'failed'; result: ApiError }

export type TaskWriteOutcome =
  /** The server took the change. */
  | { kind: 'sent'; result: ApiSuccess<unknown> }
  /**
   * The change is in the queue. `behind-queue`: the task already had changes waiting; `unreachable`:
   * the server could not be reached or is having trouble.
   */
  | { kind: 'queued'; reason: 'behind-queue' | 'unreachable'; /** What the enqueue of a create returned (a comment's temp id). */ enqueued?: unknown }
  /** Nothing was sent or queued; `result` says why (the server refused it, or the caller cannot queue). */
  | { kind: 'refused'; result: ApiError }

/** Said to a caller that cannot queue (it needs the server's answer) when changes are still waiting for the task. */
export const waitingToSyncError = (): string => t('system.offline.waitingToSync')

export interface TaskWriteDeps {
  queue: WriteQueue
  /** Ask for a replay soon: the server just answered, or a change joined a queue that is waiting. */
  requestReplay?: () => void
}

const titleMeta = (title?: string): { title?: string } => (title ? { title } : {})

/** Specs for the writes the app makes to an existing task (its fields, labels, assignees and comments). */
export const taskWrites = {
  /**
   * A change to a task's fields. `completedDue` (string or null) says the app holds the task as
   * repeating and the patch completes it: the task is read first and the completion is sent only
   * when the server still holds that occurrence, else skipped (cross-app semantics 7.5).
   * `baseDescription` is the description a notes edit started from: the task is read first and,
   * when the server's notes changed since, both versions are sent (description format, "Notes
   * changed in two places"). A queued change keeps both for the replay, which decides the same way.
   * A completion also follows the task's set days (27.4) and Pro's repeat rule (21.13), and
   * `{ done: false }` after one puts back what it changed (task-update-send.ts).
   */
  update(
    queue: WriteQueue,
    api: {
      updateTask(id: number, patch: Record<string, unknown>): Promise<ApiResult<unknown>>
      fetchTaskById?(id: number): Promise<ApiResult<unknown>>
    } & RepeatServices,
    taskId: number,
    patch: Record<string, unknown>,
    title?: string,
    options: Pick<TaskUpdateChecks, 'completedDue' | 'baseDescription'> = {}
  ): TaskWriteSpec {
    const { completedDue, baseDescription } = options
    // A task that is not on the server yet (a temp id) has no other version to read.
    const mayRead = taskId > 0 && !!api.fetchTaskById && (typeof patch.done === 'boolean' || needsRead(patch, options))
    const attempt: SendAttempt = {}
    let unsent: Record<string, unknown> | undefined
    // Asked when it is this change's turn: an earlier completion of the task has finished by then.
    const undo = () => (patch.done === false && taskId > 0 ? api.completedRepeats?.of(taskId) : null)
    const checks = (): TaskUpdateChecks => ({
      ...options,
      ...(patch.done === true ? { pattern: api.repeatPattern?.(taskId), rule: api.repeatRules?.of(taskId) } : {}),
      undo: undo(),
    })
    return {
      taskId,
      send: () => api.updateTask(taskId, patch),
      enqueue: () => {
        const repeatUndo = undo()
        return queue.enqueueUpdate(taskId, patch, {
          ...titleMeta(title),
          ...(completedDue !== undefined ? { completedDue } : {}),
          ...(baseDescription !== undefined ? { baseDescription } : {}),
          ...(attempt.unanswered ? { unanswered: true } : {}),
          ...(attempt.repeatOff ? { repeatOff: attempt.repeatOff } : {}),
          ...(repeatUndo ? { repeatUndo } : {}),
        })
      },
      ...(mayRead
        ? {
            beforeSend: async (): Promise<BeforeSend> => {
              const all = checks()
              if (!needsRead(patch, all)) return { kind: 'send' }
              const plan = await planTaskUpdate(patch, all, () => api.fetchTaskById!(taskId))
              if (plan.kind === 'failed') return { kind: 'failed', result: plan.failure }
              if (plan.kind === 'answer' && !plan.completion && !plan.undo) {
                return { kind: 'answer', result: { success: true, data: plan.task, ...(plan.repeatSkipped ? { repeatSkipped: true as const } : {}) } }
              }
              return {
                kind: 'send',
                send: async () => {
                  const sent = await sendTaskUpdate(api, taskId, plan, attempt)
                  unsent = sent.unsent
                  return sent.result
                },
              }
            },
            afterSent: async (canQueue: boolean) => {
              if (unsent && canQueue) await queue.enqueueUpdate(taskId, unsent, titleMeta(title))
            },
            // The repeat went off for a completion that did not happen: the task stays as it was.
            afterRefused: async () => {
              if (attempt.repeatOff) await sendSerially(() => api.updateTask(taskId, { ...attempt.repeatOff }))
            },
          }
        : {}),
    }
  },
  delete(
    queue: WriteQueue,
    api: { deleteTask(id: number): Promise<ApiResult<unknown>> },
    taskId: number,
    title?: string
  ): TaskWriteSpec {
    return {
      taskId,
      send: () => api.deleteTask(taskId),
      enqueue: () => queue.enqueueDelete(taskId, titleMeta(title)),
    }
  },
  addLabel(
    queue: WriteQueue,
    api: { addLabelToTask(taskId: number, labelId: number): Promise<ApiResult<unknown>> },
    taskId: number,
    label: { id: number; title?: string },
    title?: string
  ): TaskWriteSpec {
    return {
      taskId,
      send: () => api.addLabelToTask(taskId, label.id),
      enqueue: () => queue.enqueueAddLabel(taskId, label.title ? { id: label.id, title: label.title } : { id: label.id }, titleMeta(title)),
    }
  },
  addRelation(
    queue: WriteQueue,
    api: { createTaskRelation(taskId: number, otherTaskId: number, kind: string): Promise<ApiResult<unknown>> },
    taskId: number,
    otherTaskId: number,
    kind: string,
    title?: string
  ): TaskWriteSpec {
    return {
      taskId,
      send: () => api.createTaskRelation(taskId, otherTaskId, kind),
      enqueue: () => queue.enqueueAddRelation(taskId, otherTaskId, kind, titleMeta(title)),
    }
  },
  removeRelation(
    queue: WriteQueue,
    api: { deleteTaskRelation(taskId: number, kind: string, otherTaskId: number): Promise<ApiResult<unknown>> },
    taskId: number,
    otherTaskId: number,
    kind: string,
    title?: string
  ): TaskWriteSpec {
    return {
      taskId,
      send: () => api.deleteTaskRelation(taskId, kind, otherTaskId),
      enqueue: () => queue.enqueueRemoveRelation(taskId, otherTaskId, kind, titleMeta(title)),
    }
  },
  addAssignee(
    queue: WriteQueue,
    api: { addTaskAssignee(taskId: number, userId: number): Promise<ApiResult<unknown>> },
    taskId: number,
    user: { id: number; username?: string },
    title?: string
  ): TaskWriteSpec {
    return {
      taskId,
      send: () => api.addTaskAssignee(taskId, user.id),
      enqueue: () => queue.enqueueAddAssignee(taskId, user.id, { ...titleMeta(title), ...(user.username ? { username: user.username } : {}) }),
    }
  },
  removeAssignee(
    queue: WriteQueue,
    api: { removeTaskAssignee(taskId: number, userId: number): Promise<ApiResult<unknown>> },
    taskId: number,
    user: { id: number; username?: string },
    title?: string
  ): TaskWriteSpec {
    return {
      taskId,
      send: () => api.removeTaskAssignee(taskId, user.id),
      enqueue: () => queue.enqueueRemoveAssignee(taskId, user.id, { ...titleMeta(title), ...(user.username ? { username: user.username } : {}) }),
    }
  },
  createComment(
    queue: WriteQueue,
    api: { createTaskComment(taskId: number, html: string): Promise<ApiResult<unknown>> },
    taskId: number,
    html: string,
    title?: string
  ): TaskWriteSpec {
    return {
      taskId,
      kind: 'create',
      send: () => api.createTaskComment(taskId, html),
      enqueue: () => queue.enqueueCreateComment(taskId, html, titleMeta(title)),
    }
  },
  updateComment(
    queue: WriteQueue,
    api: { updateTaskComment(taskId: number, commentId: number, html: string): Promise<ApiResult<unknown>> },
    taskId: number,
    commentId: number,
    html: string,
    title?: string
  ): TaskWriteSpec {
    return {
      taskId,
      send: () => api.updateTaskComment(taskId, commentId, html),
      enqueue: () => queue.enqueueUpdateComment(taskId, commentId, html, titleMeta(title)),
    }
  },
  deleteComment(
    queue: WriteQueue,
    api: { deleteTaskComment(taskId: number, commentId: number): Promise<ApiResult<unknown>> },
    taskId: number,
    commentId: number,
    title?: string
  ): TaskWriteSpec {
    return {
      taskId,
      send: () => api.deleteTaskComment(taskId, commentId),
      enqueue: () => queue.enqueueDeleteComment(taskId, commentId, titleMeta(title)),
    }
  },
  removeLabel(
    queue: WriteQueue,
    api: { removeLabelFromTask(taskId: number, labelId: number): Promise<ApiResult<unknown>> },
    taskId: number,
    labelId: number,
    title?: string
  ): TaskWriteSpec {
    return {
      taskId,
      send: () => api.removeLabelFromTask(taskId, labelId),
      enqueue: () => queue.enqueueRemoveLabel(taskId, labelId, titleMeta(title)),
    }
  },
  /**
   * A file added in the task's editor (Browse, a drop, a pasted image). Sending it twice would
   * attach it twice, so it is queued only when the request provably never reached the server, like a
   * create. `inline` puts the image at the end of the notes once the queued upload goes through.
   */
  upload(
    queue: WriteQueue,
    api: { uploadTaskAttachment(taskId: number, bytes: Uint8Array, name: string, mime: string): Promise<ApiResult<unknown>> },
    taskId: number,
    file: { bytes: Uint8Array; name: string; mime: string },
    options: { inline?: boolean; title?: string } = {}
  ): TaskWriteSpec {
    return {
      taskId,
      kind: 'create',
      send: () => api.uploadTaskAttachment(taskId, file.bytes, file.name, file.mime),
      enqueue: () =>
        queue.enqueueUpload(taskId, { name: file.name, mime: file.mime, bytes: file.bytes }, { addImageToken: options.inline === true, ...titleMeta(options.title) }),
    }
  },
}

// Requests that change tasks leave one at a time, whatever task they are for. Vikunja's default
// database is SQLite, which answers parallel writes with "database is locked" (a 500). A bulk change
// from the selection bar or the context menu used to send one request per task at once and lost
// some of them to the offline queue. The renderer still updates its caches optimistically; only the
// requests wait for each other.
//
// When the server cannot be reached the request in front fails only after the network timeout
// (about 10 s). The requests behind it would each wait their own timeout in turn, so a bulk change
// of 30 tasks would hang for minutes before the last one reached the offline queue. A network
// failure therefore fails every waiting request at once, without sending it, with an error the
// callers classify as queueable. A request that arrives later tries the network again.
let sending = false
const sendWaiting: Array<(skipped: ApiError | null) => void> = []

/**
 * What a request that was never sent answers after an earlier one failed on the network. It reads as
 * a connection error: nothing reached the server, so even a create may be queued safely.
 */
export const NOT_SENT_AFTER_NETWORK_FAILURE: ApiError = {
  success: false,
  // i18n-ignore: matched by its wording (error-classify and its callers); shown through error-words.ts
  error: 'Network error: the server could not be reached, so this change was not sent (ENETUNREACH)',
}

/** Whether a result is a failure to reach the server (no HTTP status and a retriable error, or a web page instead of the API). */
function isNetworkFailure(result: unknown): boolean {
  if (!result || typeof result !== 'object') return false
  const r = result as { success?: unknown; error?: unknown; statusCode?: unknown }
  if (r.success !== false || typeof r.error !== 'string') return false
  return isUnreachableFailure(r as { error: string; statusCode?: number; notApiResponse?: boolean })
}

/**
 * Run a request after every earlier one has finished (successfully or not). It starts at once when
 * none is running. If the request in front fails on the network, this one is not sent and answers
 * `NOT_SENT_AFTER_NETWORK_FAILURE` (every caller passes API results, which have that shape).
 */
export async function sendSerially<T>(send: () => Promise<T>): Promise<T> {
  if (sending) {
    const skipped = await new Promise<ApiError | null>((resolve) => sendWaiting.push(resolve))
    if (skipped) return skipped as unknown as T
  } else {
    sending = true
  }
  let unreachable = false
  try {
    const result = await oneWriterAtATime(send)
    unreachable = isNetworkFailure(result)
    return result
  } finally {
    if (unreachable && sendWaiting.length > 0) {
      for (const waiting of sendWaiting.splice(0)) waiting(NOT_SENT_AFTER_NETWORK_FAILURE)
      sending = false
    } else {
      const next = sendWaiting.shift()
      if (next) next(null)
      else sending = false
    }
  }
}

// One chain of pending writes per task and queue. Entries remove themselves when the chain drains.
const chains = new WeakMap<WriteQueue, Map<number, Promise<void>>>()

function runInOrder<T>(queue: WriteQueue, taskId: number, step: () => Promise<T>): Promise<T> {
  let byTask = chains.get(queue)
  if (!byTask) {
    byTask = new Map()
    chains.set(queue, byTask)
  }
  const tasks = byTask
  const run = (tasks.get(taskId) ?? Promise.resolve()).then(step)
  const tail = run.then(
    () => undefined,
    () => undefined
  )
  tasks.set(taskId, tail)
  void tail.then(() => {
    if (tasks.get(taskId) === tail) tasks.delete(taskId)
  })
  return run
}

const saveFailed = (error: unknown, statusCode?: number): ApiError => ({
  success: false,
  error: t('system.offline.couldNotSave', { reason: error instanceof Error ? error.message : String(error) }),
  ...(statusCode !== undefined ? { statusCode } : {}),
})

/**
 * Make one change to an existing task. `options.queue` says whether the caller can live with the
 * change being queued: true for the main window's edits and Quick View, false for a caller that
 * needs the server's answer (it then gets a refusal instead of a queued change).
 */
export function writeTask(deps: TaskWriteDeps, spec: TaskWriteSpec, options: Pick<TaskWriteOptions, 'queue'> = {}): Promise<TaskWriteOutcome> {
  const { queue } = deps
  const canQueue = options.queue === true

  const enqueue = async (reason: 'behind-queue' | 'unreachable', original?: { statusCode?: number }): Promise<TaskWriteOutcome> => {
    let enqueued: unknown
    try {
      enqueued = await spec.enqueue()
    } catch (err) {
      return { kind: 'refused', result: saveFailed(err, original?.statusCode) }
    }
    if (reason === 'behind-queue') deps.requestReplay?.()
    // A queued create answers what the queue made of it (a comment's temp id); a change answers nothing more.
    return spec.kind === 'create' ? { kind: 'queued', reason, enqueued } : { kind: 'queued', reason }
  }

  const write = async (): Promise<TaskWriteOutcome> => {
    if (queue.hasPendingFor(spec.taskId)) {
      if (!canQueue) return { kind: 'refused', result: { success: false, error: waitingToSyncError() } }
      return enqueue('behind-queue')
    }

    let send = spec.send
    if (spec.beforeSend) {
      let before: BeforeSend
      try {
        before = await spec.beforeSend()
      } catch (err) {
        before = { kind: 'failed', result: { success: false, error: err instanceof Error ? err.message : String(err) } }
      }
      if (before.kind === 'answer') return { kind: 'sent', result: before.result }
      if (before.kind === 'failed') {
        if (canQueue && isQueueableFailure(before.result, spec.kind ?? 'change')) return enqueue('unreachable', before.result)
        return { kind: 'refused', result: before.result }
      }
      if (before.send) send = before.send
    }

    let result: ApiResult<unknown>
    try {
      result = await sendSerially(send)
    } catch (err) {
      result = { success: false, error: err instanceof Error ? err.message : String(err) }
    }
    if (result.success) {
      try {
        await spec.afterSent?.(canQueue)
      } catch (err) {
        console.warn('[offline-queue] could not save:', err instanceof Error ? err.message : err)
      }
      // The server answered: a good moment to send what is waiting for other tasks.
      if (queue.counts().pending > 0) deps.requestReplay?.()
      return { kind: 'sent', result }
    }
    if (canQueue && isQueueableFailure(result, spec.kind ?? 'change')) return enqueue('unreachable', result)
    return { kind: 'refused', result }
  }

  return runInOrder(queue, spec.taskId, async (): Promise<TaskWriteOutcome> => {
    const outcome = await write()
    if (outcome.kind === 'refused') await spec.afterRefused?.().catch(() => {})
    return outcome
  })
}

/** What `deleteTasks` did: `deleted` are the tasks that are gone from the server. */
export interface TaskDeletesOutcome {
  outcome: TaskWriteOutcome
  deleted: number[]
}

/**
 * Delete tasks that belong together, in the given order (a task's subtasks first, then the task).
 *
 * With `options.queue` every delete is in the queue file before the first request goes out, so
 * quitting or a crash while a server that accepts the connection never answers (about 10 s) does not
 * lose them. They only start to count as waiting when the server turns out to be unreachable, and
 * then all at once: the rest is not tried one by one, each with its own timeout (Vicu-Mobile#140).
 * A refusal stops there and nothing that was not sent yet stays behind.
 */
interface HeldDelete {
  id: string
  hadPending: boolean
}

export async function deleteTasks(
  deps: TaskWriteDeps,
  api: { deleteTask(id: number): Promise<ApiResult<unknown>> },
  targets: ReadonlyArray<{ id: number; title?: string }>,
  options: Pick<TaskWriteOptions, 'queue'> = {}
): Promise<TaskDeletesOutcome> {
  const { queue } = deps
  const held = options.queue === true ? await holdDeletes(queue, targets) : new Map<number, HeldDelete>()
  const deleted: number[] = []
  const deferredHeld: string[] = []
  const deferredUnheld: Array<{ id: number; title?: string }> = []
  let outcome: TaskWriteOutcome = { kind: 'sent', result: { success: true, data: null } }
  const drop = (ids: string[], deletedTaskIds?: number[]): Promise<void> =>
    queue.dropHeld(ids, deletedTaskIds).catch((err) => console.warn('[offline-queue] could not save:', err instanceof Error ? err.message : err))

  for (let i = 0; i < targets.length; i++) {
    const target = targets[i]
    const entry = held.get(target.id)
    if (entry === undefined) {
      if (options.queue === true && (target.id < 0 || queue.hasPendingFor(target.id))) {
        // Offline-created task or unheld target with pending changes: wait until live deletes aren't refused.
        deferredUnheld.push(target)
        continue
      }
      const one = await writeTask(deps, taskWrites.delete(queue, api, target.id, target.title), options)
      if (one.kind === 'refused') {
        await drop([...held.values()].map((h) => h.id))
        return { outcome: one, deleted }
      }
      if (one.kind === 'sent') deleted.push(target.id)
      else outcome = one
      continue
    }
    if (entry.hadPending) {
      // Already had pending changes: keep its held delete staged until we know no live target is refused.
      deferredHeld.push(entry.id)
      continue
    }
    const result = await runInOrder(queue, target.id, async (): Promise<ApiResult<unknown>> => {
      try {
        return await sendSerially(() => api.deleteTask(target.id))
      } catch (err) {
        return { success: false, error: err instanceof Error ? err.message : String(err) }
      }
    })
    if (result.success || (result.statusCode === 404 && !result.notApiResponse)) {
      // A 404: another device deleted it already, which is what was asked for (as in the replay).
      held.delete(target.id)
      await drop([entry.id], [target.id])
      deleted.push(target.id)
      continue
    }
    if (!isQueueableFailure(result, 'change')) {
      await drop([...held.values()].map((h) => h.id))
      return { outcome: { kind: 'refused', result }, deleted }
    }
    const releasedTaskIds = new Set(held.keys())
    try {
      await queue.releaseHeld([...held.values()].map((h) => h.id))
    } catch (err) {
      console.warn('[offline-queue] could not save:', err instanceof Error ? err.message : err)
    }
    held.clear()
    outcome = { kind: 'queued', reason: 'unreachable' }
    // Everything held waits in the queue now; any remaining unheld targets (e.g. offline temp tasks)
    // join in order.
    try {
      for (const rest of [...deferredUnheld, ...targets.slice(i + 1)]) {
        if (!releasedTaskIds.has(rest.id)) await queue.enqueueDelete(rest.id, titleMeta(rest.title))
      }
    } catch (err) {
      return { outcome: { kind: 'refused', result: saveFailed(err) }, deleted }
    }
    return { outcome, deleted }
  }

  if (deferredHeld.length > 0) {
    try {
      await queue.releaseHeld(deferredHeld)
    } catch (err) {
      return { outcome: { kind: 'refused', result: saveFailed(err) }, deleted }
    }
    outcome = { kind: 'queued', reason: 'behind-queue' }
  }
  for (const target of deferredUnheld) {
    try {
      await queue.enqueueDelete(target.id, titleMeta(target.title))
      if (outcome.kind === 'sent') outcome = { kind: 'queued', reason: 'behind-queue' }
    } catch (err) {
      return { outcome: { kind: 'refused', result: saveFailed(err) }, deleted }
    }
  }
  if ((deleted.length > 0 || deferredHeld.length > 0 || deferredUnheld.length > 0) && queue.counts().pending > 0) {
    deps.requestReplay?.()
  }
  return { outcome, deleted }
}

/** Put the deletes in the queue file before anything is sent; none when they cannot be saved. */
async function holdDeletes(queue: WriteQueue, targets: ReadonlyArray<{ id: number; title?: string }>): Promise<Map<number, HeldDelete>> {
  const held = new Map<number, HeldDelete>()
  const saves: Promise<void>[] = []
  for (const target of targets) {
    const hold = queue.holdDelete(target.id, titleMeta(target.title))
    if (!hold) continue
    held.set(target.id, { id: hold.id, hadPending: hold.hadPending })
    saves.push(hold.saved)
  }
  const results = await Promise.allSettled(saves)
  if (results.every((r) => r.status === 'fulfilled')) return held
  // The disk is full, say: the deletes go out without the safety net, as any other change does.
  await queue.dropHeld([...held.values()].map((h) => h.id)).catch(() => {})
  return new Map()
}

/** What a queue-aware IPC call answers: the server's result, the queued marker, or the refusal. */
export function taskWriteReply(outcome: TaskWriteOutcome): ApiResult<unknown> | QueuedWriteReply {
  if (outcome.kind === 'sent') return outcome.result
  if (outcome.kind === 'queued') return { success: true, queued: true, data: null }
  return outcome.result
}

/** Read the optional trailing argument of a task write call; anything else means "cannot queue". */
export function parseTaskWriteOptions(value: unknown): TaskWriteOptions {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  const raw = value as Record<string, unknown>
  const options: TaskWriteOptions = {}
  if (raw.queue === true) options.queue = true
  if (typeof raw.title === 'string' && raw.title) options.title = raw.title
  if (typeof raw.labelTitle === 'string' && raw.labelTitle) options.labelTitle = raw.labelTitle
  if (typeof raw.username === 'string' && raw.username) options.username = raw.username
  if (typeof raw.completedDue === 'string' || raw.completedDue === null) options.completedDue = raw.completedDue
  if (typeof raw.baseDescription === 'string') options.baseDescription = raw.baseDescription
  return options
}
