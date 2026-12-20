import { randomBytes } from 'crypto'
import { sanitizeAttachmentFileName } from '../attachment-safety'
import { JsonFileStore, type LoadStatus } from '../json-file-store'
import { sanitizeTaskPatch } from '../../shared/merge-patches'
import type {
  OfflineCreateInput,
  OfflineCreateResult,
  OfflineEnqueueResult,
  OfflineFailureReason,
  OfflineImageInput,
  OfflineLabelRef,
  OfflineQueueCounts,
  OfflineQueueItemView,
  OfflineQueueSnapshot,
  OfflineUploadView,
} from '../../shared/offline-queue-types'
import { OfflineAttachmentFiles } from './attachments'
import { isSameOwner, type OfflineOwner } from './owner'
import {
  cancelPatchKeys,
  mergeAddAssignee,
  mergeAddRelation,
  mergeRemoveRelation,
  mergeAddLabel,
  mergeCreateComment,
  mergeDelete,
  mergeDeleteComment,
  mergeRemoveAssignee,
  mergeRemoveLabel,
  mergeUpdate,
  mergeUpdateComment,
  remapTempCommentId,
  remapTempId,
  type MergeOutcome,
} from './queue-merge'
import { parseQueueData } from './queue-parse'
import { describeAction, pendingCreateTitles } from './summary'
import { t } from '../../shared/i18n'
import {
  MAX_RESOLVED_IDS,
  emptyQueueData,
  hasTaskId,
  pendingIdFor,
  type AddAssigneeAction,
  type AddRelationAction,
  type RemoveRelationAction,
  type AddLabelAction,
  type CreateAction,
  type CreateCommentAction,
  type DeleteCommentAction,
  type RemoveAssigneeAction,
  type UpdateCommentAction,
  type DeleteAction,
  type FailedAction,
  type QueueData,
  type QueuedAction,
  type RemoveLabelAction,
  type UpdateAction,
  type UploadAttachmentAction,
} from './types'

/** Failed actions stay visible this long, then the server's version of the task wins again. */
export const FAILED_RETENTION_MS = 14 * 24 * 60 * 60 * 1000
export const MAX_FAILED_ENTRIES = 100
/** Pasted images are stored on disk until they can be uploaded; keep an offline paste bounded. */
export const MAX_QUEUED_IMAGE_BYTES = 25 * 1024 * 1024
export const MAX_QUEUED_IMAGES = 20
/** All images of one create together. */
export const MAX_QUEUED_IMAGE_TOTAL_BYTES = 100 * 1024 * 1024

export interface OfflineQueueOptions {
  queuePath: string
  attachmentsDir: string
  now?: () => Date
  newId?: () => string
  /**
   * The account the app is signed in to right now, or null when none is configured. Every new
   * action is stamped with it, and `failForeign` uses it to find actions that belong to another.
   */
  getOwner?: () => OfflineOwner | null
}

export interface FailureInfo {
  error: string
  statusCode?: number
  reason: OfflineFailureReason
}

interface Meta {
  /** Task title for the summary line. */
  title?: string
}

const IMAGE_MIME = /^[a-z0-9][a-z0-9.+-]*\/[a-z0-9][a-z0-9.+-]*$/i

/** What the task's attachment list shows of a queued upload. */
function uploadView(action: UploadAttachmentAction): OfflineUploadView {
  return { name: action.name, inline: action.addImageToken === true }
}

/**
 * The offline queue: pending actions, the failed log, temp-id bookkeeping and their persistence
 * (D-SYNC-2/3/4/5, D-QE-1). It has no Electron or network dependency, so everything here runs in
 * unit tests against a temp folder.
 *
 * All state lives in memory and every mutation is applied synchronously, then persisted with an
 * atomic async write. Each mutating method returns a promise that resolves once the change is on
 * disk, so a caller that tells the user "saved offline" can wait for it. Because the in-memory
 * change happens before the first `await`, concurrent calls are applied in call order.
 */
export class OfflineQueue {
  readonly files: OfflineAttachmentFiles
  loadStatus: LoadStatus = 'missing'

  private readonly store: JsonFileStore<QueueData>
  private readonly now: () => Date
  private readonly newId: () => string
  private readonly getOwner: () => OfflineOwner | null
  private readonly listeners = new Set<() => void>()
  private inFlightId: string | null = null
  /**
   * Deletes whose request is on its way outside the replay (`holdDelete`). In memory only: after a
   * restart they are ordinary waiting changes.
   */
  private readonly held = new Set<string>()
  private replaying = false
  private authProblem: { error: string; since: string } | null = null

  constructor(options: OfflineQueueOptions) {
    this.now = options.now ?? (() => new Date())
    this.newId = options.newId ?? (() => randomBytes(8).toString('hex'))
    this.getOwner = options.getOwner ?? (() => null)
    this.files = new OfflineAttachmentFiles(options.attachmentsDir)
    this.store = new JsonFileStore<QueueData>({
      path: options.queuePath,
      backup: true,
      quarantineCorrupt: true,
      label: 'offline queue', // i18n-ignore: log label
      empty: emptyQueueData,
      parse: parseQueueData,
    })
  }

  private get data(): QueueData {
    return this.store.state
  }

  /** Read the queue file (once, synchronously, at startup). A corrupt file falls back to its `.bak`. */
  load(): LoadStatus {
    this.loadStatus = this.store.load()
    if (this.pruneFailed().length > 0) void this.store.save().catch(() => {})
    return this.loadStatus
  }

  onChange(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private emit(): void {
    for (const listener of this.listeners) {
      try {
        listener()
      } catch (err) {
        console.warn('[offline-queue] change listener failed:', err instanceof Error ? err.message : err)
      }
    }
  }

  // --- Reads (memory only) ---------------------------------------------------------------

  getPending(): readonly QueuedAction[] {
    return this.data.actions
  }

  getFailed(): readonly FailedAction[] {
    return this.data.failed
  }

  isReplaying(): boolean {
    return this.replaying
  }

  getAuthProblem(): { error: string; since: string } | null {
    return this.authProblem
  }

  /**
   * How many changes are waiting, as the user counts them: a task created offline is one change
   * however many labels and images ride along with it. From memory, never from the file.
   */
  counts(): OfflineQueueCounts {
    const pendingCreates = new Set<number>()
    for (const a of this.data.actions) if (a.type === 'create') pendingCreates.add(a.tempId)
    let pending = 0
    for (const a of this.data.actions) {
      if (this.held.has(a.id)) continue
      const isCreateFollowUp = (a.type === 'add-label' || a.type === 'upload-attachment') && pendingCreates.has(a.taskId)
      if (!isCreateFollowUp) pending++
    }
    return { pending, failed: this.data.failed.length }
  }

  snapshot(): OfflineQueueSnapshot {
    const titles = pendingCreateTitles(this.data.actions)
    return {
      pending: this.data.actions.filter((a) => !this.held.has(a.id)).map((a): OfflineQueueItemView => {
        const view: OfflineQueueItemView = {
          id: a.id,
          type: a.type,
          summary: describeAction(a, titles),
          createdAt: a.createdAt,
          attempts: a.attempts,
        }
        if (a.type === 'upload-attachment') view.upload = uploadView(a)
        if (hasTaskId(a)) view.taskId = a.taskId
        else {
          view.taskId = a.tempId
          view.create = {
            tempId: a.tempId,
            pendingId: pendingIdFor(a.id),
            projectId: a.projectId,
            fields: a.fields,
            done: a.done === true,
          }
        }
        return view
      }),
      failed: this.data.failed.map((f) => ({
        id: f.id,
        type: f.action.type,
        summary: describeAction(f.action, titles),
        error: f.error,
        statusCode: f.statusCode,
        reason: f.reason,
        failedAt: f.failedAt,
        groupId: f.groupId,
        taskId: hasTaskId(f.action) ? f.action.taskId : f.action.tempId,
        ...(f.action.type === 'upload-attachment' ? { upload: uploadView(f.action) } : {}),
      })),
      replaying: this.replaying,
      authProblem: this.authProblem,
      loadStatus: this.loadStatus,
    }
  }

  /**
   * Whether any pending action (including the one being sent right now) belongs to this task, a
   * pending create of it included. While it does, a newer change to the task must join the queue
   * instead of going straight to the server, or the replay would later send the older change on top.
   */
  hasPendingFor(taskId: number): boolean {
    return this.data.actions.some(
      (a) => !this.held.has(a.id) && (a.type === 'create' ? a.tempId === taskId : a.taskId === taskId)
    )
  }

  /**
   * Turn whatever a window calls a task into the number the queue uses: a real id, a negative temp
   * id still pending, `pending_<actionId>`, or either of those after the create replayed (the
   * real id). Null when the task is not known: it was never queued, or its create failed.
   */
  resolveTaskRef(ref: number | string): number | null {
    if (typeof ref === 'string') {
      const trimmed = ref.trim()
      if (trimmed.startsWith('pending_')) {
        const create = this.data.actions.find((a): a is CreateAction => a.type === 'create' && pendingIdFor(a.id) === trimmed)
        if (create) return create.tempId
        return this.data.resolved[trimmed] ?? null
      }
      if (!/^-?\d+$/.test(trimmed)) return null
      return this.resolveTaskRef(Number(trimmed))
    }

    if (!Number.isInteger(ref) || ref === 0) return null
    if (ref > 0) return ref
    if (this.data.actions.some((a) => a.type === 'create' && a.tempId === ref)) return ref
    return this.data.resolved[String(ref)] ?? null
  }

  private requireTask(ref: number | string): number {
    const taskId = this.resolveTaskRef(ref)
    if (taskId === null) throw new Error(t('system.offline.taskNoLongerPending'))
    return taskId
  }

  // --- Enqueue -----------------------------------------------------------------------------

  /** The fields every action carries. */
  private stamp(meta: Meta = {}): { id: string; createdAt: string; attempts: 0; title?: string; owner?: OfflineOwner } {
    const owner = this.getOwner()
    const base = {
      id: this.newId(),
      createdAt: this.now().toISOString(),
      attempts: 0 as const,
      ...(owner ? { owner: { ...owner } } : {}),
    }
    return meta.title ? { ...base, title: meta.title } : base
  }

  private apply(outcome: MergeOutcome): Promise<void> {
    this.data.actions = outcome.actions
    return this.commit(outcome.removed)
  }

  /**
   * Queue a change to a task's fields as a merge patch. Merges into a queued update of the same
   * task, or into the task's pending create (an edit of a task that was never created is just a
   * better create).
   */
  async enqueueUpdate(
    ref: number | string,
    patch: Record<string, unknown>,
    meta: Meta & {
      /** The due date a completion of a repeating task completed (cross-app semantics 7.5). */
      completedDue?: string | null
      /** The description a notes edit started from (description format, "Notes changed in two places"). */
      baseDescription?: string
    } & Pick<UpdateAction, 'unanswered' | 'repeatOff' | 'repeatUndo'> = {}
  ): Promise<OfflineEnqueueResult> {
    const taskId = this.requireTask(ref)
    const clean = { ...sanitizeTaskPatch(patch) }
    // Behind a completion that is still waiting or being sent, what is remembered belongs to an
    // earlier one: the replay asks again once that completion is on the server.
    const undoes = clean.done === false && !this.data.actions.some((a) => a.type === 'update' && a.taskId === taskId && a.patch.done === true)
    const action: UpdateAction = {
      ...this.stamp(meta),
      type: 'update',
      taskId,
      patch: clean,
      ...(meta.completedDue !== undefined && clean.done === true ? { completedDue: meta.completedDue } : {}),
      ...(typeof meta.baseDescription === 'string' && 'description' in clean ? { baseDescription: meta.baseDescription } : {}),
      ...(meta.unanswered && clean.done === true ? { unanswered: true } : {}),
      ...(meta.repeatOff && clean.done === true ? { repeatOff: meta.repeatOff } : {}),
      ...(meta.repeatUndo && undoes ? { repeatUndo: meta.repeatUndo } : {}),
    }
    const outcome = mergeUpdate(this.data.actions, action, this.inFlightId, this.held)
    if (outcome.noop && outcome.removed.length === 0) return { actionId: '', taskId, folded: true }
    await this.apply(outcome)
    return { actionId: outcome.foldedInto ?? action.id, taskId, folded: !outcome.appended }
  }

  /** Complete or reopen a task: `enqueueUpdate(ref, { done })`. */
  enqueueComplete(ref: number | string, done: boolean, meta: Meta & { completedDue?: string | null } = {}): Promise<OfflineEnqueueResult> {
    return this.enqueueUpdate(ref, { done }, meta)
  }

  /** Delete a task. A task that only exists as a pending create just disappears from the queue. */
  async enqueueDelete(ref: number | string, meta: Meta = {}): Promise<OfflineEnqueueResult> {
    const taskId = this.requireTask(ref)
    const action: DeleteAction = { ...this.stamp(meta), type: 'delete', taskId }
    const outcome = mergeDelete(this.data.actions, action, this.inFlightId, this.held)
    if (outcome.noop && outcome.removed.length === 0) return { actionId: '', taskId, folded: true }
    await this.apply(outcome)
    return { actionId: action.id, taskId, folded: !outcome.appended }
  }

  /**
   * See `WriteQueue.holdDelete`. Stages a held delete in the queue file without dropping existing
   * pending actions for the task yet (so a refused delete leaves prior edits intact).
   */
  holdDelete(taskId: number, meta: Meta = {}): { id: string; hadPending: boolean; saved: Promise<void> } | null {
    if (taskId <= 0) return null
    if (this.data.actions.some((a) => a.type === 'delete' && a.taskId === taskId && !this.held.has(a.id))) return null
    const hadPending = this.hasPendingFor(taskId)
    const action: DeleteAction = { ...this.stamp(meta), type: 'delete', taskId }
    this.held.add(action.id)
    this.data.actions = [...this.data.actions, action]
    return { id: action.id, hadPending, saved: this.commit() }
  }

  /**
   * The server could not be reached (or deferred deletes are now committing): release held deletes
   * into the real queue and drop non-in-flight dependent actions for those tasks.
   */
  async releaseHeld(ids: readonly string[]): Promise<void> {
    if (ids.length === 0) return
    const released = new Set(ids)
    const deletedTaskIds = new Set<number>()
    for (const a of this.data.actions) {
      if (released.has(a.id) && a.type === 'delete') deletedTaskIds.add(a.taskId)
    }
    for (const id of ids) this.held.delete(id)
    const dependent = (a: QueuedAction): boolean =>
      a.id !== this.inFlightId &&
      ((hasTaskId(a) && deletedTaskIds.has(a.taskId) && a.type !== 'delete') ||
        ((a.type === 'add-relation' || a.type === 'remove-relation') && deletedTaskIds.has(a.otherTaskId)))
    const removed = this.data.actions.filter(dependent)
    if (removed.length > 0) {
      const removedIds = new Set(removed.map((a) => a.id))
      this.data.actions = this.data.actions.filter((a) => !removedIds.has(a.id))
      await this.commit(removed)
    } else {
      this.emit()
    }
  }

  /**
   * The server answered: remove held deletes from the queue. When `deletedTaskIds` are given
   * (the server confirmed deletion), drop any concurrent queued actions for those tasks too.
   * On refusal (`deletedTaskIds` omitted), other pending actions for the task stay intact.
   */
  async dropHeld(ids: readonly string[], deletedTaskIds?: readonly number[]): Promise<void> {
    if (ids.length === 0) return
    const gone = new Set(ids)
    const deleted = deletedTaskIds && deletedTaskIds.length > 0 ? new Set(deletedTaskIds) : null
    const dependent = (a: QueuedAction): boolean =>
      deleted !== null &&
      a.id !== this.inFlightId &&
      ((hasTaskId(a) && deleted.has(a.taskId) && a.type !== 'delete') ||
        ((a.type === 'add-relation' || a.type === 'remove-relation') && deleted.has(a.otherTaskId)))
    const removed = this.data.actions.filter((a) => gone.has(a.id) || dependent(a))
    const removedIds = new Set(removed.map((a) => a.id))
    this.data.actions = this.data.actions.filter((a) => !removedIds.has(a.id))
    for (const id of ids) this.held.delete(id)
    await this.commit(removed.filter((a) => !gone.has(a.id)))
  }

  async enqueueAddLabel(ref: number | string, label: OfflineLabelRef, meta: Meta = {}): Promise<OfflineEnqueueResult> {
    const taskId = this.requireTask(ref)
    // i18n-ignore: an argument check the app's own UI cannot trigger
    if (label.id === undefined && !label.title?.trim()) throw new Error('A label needs an id or a title')
    const action: AddLabelAction = {
      ...this.stamp(meta),
      type: 'add-label',
      taskId,
      labelId: label.id,
      labelTitle: label.title?.trim() || undefined,
    }
    const outcome = mergeAddLabel(this.data.actions, action, this.inFlightId, this.held)
    if (outcome.noop && outcome.removed.length === 0) return { actionId: '', taskId, folded: true }
    await this.apply(outcome)
    return { actionId: action.id, taskId, folded: !outcome.appended }
  }

  async enqueueRemoveLabel(ref: number | string, labelId: number, meta: Meta = {}): Promise<OfflineEnqueueResult> {
    const taskId = this.requireTask(ref)
    const action: RemoveLabelAction = { ...this.stamp(meta), type: 'remove-label', taskId, labelId }
    const outcome = mergeRemoveLabel(this.data.actions, action, this.inFlightId, this.held)
    if (outcome.noop && outcome.removed.length === 0) return { actionId: '', taskId, folded: true }
    await this.apply(outcome)
    return { actionId: action.id, taskId, folded: !outcome.appended }
  }

  /** A relation between two tasks (decision 24); either may be a temp id. Cancels a queued removal of it. */
  async enqueueAddRelation(ref: number | string, otherRef: number | string, kind: string, meta: Meta = {}): Promise<OfflineEnqueueResult> {
    const taskId = this.requireTask(ref)
    const otherTaskId = this.requireTask(otherRef)
    const action: AddRelationAction = { ...this.stamp(meta), type: 'add-relation', taskId, otherTaskId, kind }
    const outcome = mergeAddRelation(this.data.actions, action, this.inFlightId, this.held)
    if (outcome.noop && outcome.removed.length === 0) return { actionId: '', taskId, folded: true }
    await this.apply(outcome)
    return { actionId: action.id, taskId, folded: !outcome.appended }
  }

  /** A relation's removal. Cancels a queued add of it. */
  async enqueueRemoveRelation(ref: number | string, otherRef: number | string, kind: string, meta: Meta = {}): Promise<OfflineEnqueueResult> {
    const taskId = this.requireTask(ref)
    const otherTaskId = this.requireTask(otherRef)
    const action: RemoveRelationAction = { ...this.stamp(meta), type: 'remove-relation', taskId, otherTaskId, kind }
    const outcome = mergeRemoveRelation(this.data.actions, action, this.inFlightId, this.held)
    if (outcome.noop && outcome.removed.length === 0) return { actionId: '', taskId, folded: true }
    await this.apply(outcome)
    return { actionId: action.id, taskId, folded: !outcome.appended }
  }

  /** Assign a user to a task (cross-app semantics 9.6). Cancels a queued unassign of the same user. */
  async enqueueAddAssignee(ref: number | string, userId: number, meta: Meta & { username?: string } = {}): Promise<OfflineEnqueueResult> {
    const taskId = this.requireTask(ref)
    // i18n-ignore: an argument check the app's own UI cannot trigger
    if (!Number.isInteger(userId) || userId <= 0) throw new Error('An assignee needs a user id')
    const action: AddAssigneeAction = {
      ...this.stamp(meta),
      type: 'add-assignee',
      taskId,
      userId,
      ...(meta.username ? { username: meta.username } : {}),
    }
    const outcome = mergeAddAssignee(this.data.actions, action, this.inFlightId, this.held)
    if (outcome.noop && outcome.removed.length === 0) return { actionId: '', taskId, folded: true }
    await this.apply(outcome)
    return { actionId: action.id, taskId, folded: !outcome.appended }
  }

  /** Unassign a user. Cancels a queued assign of the same user. */
  async enqueueRemoveAssignee(ref: number | string, userId: number, meta: Meta & { username?: string } = {}): Promise<OfflineEnqueueResult> {
    const taskId = this.requireTask(ref)
    // i18n-ignore: an argument check the app's own UI cannot trigger
    if (!Number.isInteger(userId) || userId <= 0) throw new Error('An assignee needs a user id')
    const action: RemoveAssigneeAction = {
      ...this.stamp(meta),
      type: 'remove-assignee',
      taskId,
      userId,
      ...(meta.username ? { username: meta.username } : {}),
    }
    const outcome = mergeRemoveAssignee(this.data.actions, action, this.inFlightId, this.held)
    if (outcome.noop && outcome.removed.length === 0) return { actionId: '', taskId, folded: true }
    await this.apply(outcome)
    return { actionId: action.id, taskId, folded: !outcome.appended }
  }

  /** Queue a new comment. It gets a negative temp id that queued edits and deletes of it use. */
  async enqueueCreateComment(ref: number | string, comment: string, meta: Meta = {}): Promise<OfflineEnqueueResult & { tempCommentId: number }> {
    const taskId = this.requireTask(ref)
    // i18n-ignore: an argument check the app's own UI cannot trigger
    if (!comment.trim()) throw new Error('A comment needs text')
    const tempCommentId = this.data.lastTempId - 1
    const action: CreateCommentAction = { ...this.stamp(meta), type: 'create-comment', taskId, tempCommentId, comment }
    const outcome = mergeCreateComment(this.data.actions, action, this.held)
    if (outcome.noop && outcome.removed.length === 0) return { actionId: '', taskId, folded: true, tempCommentId }
    this.data.lastTempId = tempCommentId
    await this.apply(outcome)
    return { actionId: action.id, taskId, folded: false, tempCommentId }
  }

  /** Queue an edit of a comment: folds into its pending create or a queued edit of it. */
  async enqueueUpdateComment(ref: number | string, commentId: number, comment: string, meta: Meta = {}): Promise<OfflineEnqueueResult> {
    const taskId = this.requireTask(ref)
    // i18n-ignore: an argument check the app's own UI cannot trigger
    if (!Number.isInteger(commentId) || commentId === 0) throw new Error('That comment is not known')
    // i18n-ignore: an argument check the app's own UI cannot trigger
    if (!comment.trim()) throw new Error('A comment needs text')
    if (commentId < 0 && !this.hasCommentRef(commentId)) throw new Error(t('system.offline.commentNoLongerPending'))
    const action: UpdateCommentAction = { ...this.stamp(meta), type: 'update-comment', taskId, commentId, comment }
    const outcome = mergeUpdateComment(this.data.actions, action, this.inFlightId, this.held)
    if (outcome.noop && outcome.removed.length === 0) return { actionId: '', taskId, folded: true }
    await this.apply(outcome)
    return { actionId: outcome.foldedInto ?? action.id, taskId, folded: !outcome.appended }
  }

  /** Queue the deletion of a comment. A comment that was never created just leaves the queue. */
  async enqueueDeleteComment(ref: number | string, commentId: number, meta: Meta = {}): Promise<OfflineEnqueueResult> {
    const taskId = this.requireTask(ref)
    // i18n-ignore: an argument check the app's own UI cannot trigger
    if (!Number.isInteger(commentId) || commentId === 0) throw new Error('That comment is not known')
    const action: DeleteCommentAction = { ...this.stamp(meta), type: 'delete-comment', taskId, commentId }
    const outcome = mergeDeleteComment(this.data.actions, action, this.inFlightId, this.held)
    if (outcome.noop && outcome.removed.length === 0) return { actionId: '', taskId, folded: true }
    await this.apply(outcome)
    return { actionId: outcome.appended ? action.id : '', taskId, folded: !outcome.appended }
  }

  /** Whether a temp comment id still belongs to a queued create (or a resolved one). */
  private hasCommentRef(tempCommentId: number): boolean {
    return (
      this.data.actions.some((a) => a.type === 'create-comment' && a.tempCommentId === tempCommentId) ||
      this.data.resolved[`comment:${tempCommentId}`] !== undefined
    )
  }

  /** The real id of a comment created offline, once its create replayed. */
  resolveCommentRef(commentId: number): number | null {
    if (commentId > 0) return commentId
    if (this.data.actions.some((a) => a.type === 'create-comment' && a.tempCommentId === commentId)) return commentId
    return this.data.resolved[`comment:${commentId}`] ?? null
  }

  /** The queued comment actions of one task, in queue order (the thread overlays them). */
  commentActionsFor(taskId: number): Array<CreateCommentAction | UpdateCommentAction | DeleteCommentAction> {
    return this.data.actions.filter(
      (a): a is CreateCommentAction | UpdateCommentAction | DeleteCommentAction =>
        (a.type === 'create-comment' || a.type === 'update-comment' || a.type === 'delete-comment') && a.taskId === taskId
    )
  }

  /**
   * Queue a new task with everything the user set. Labels and pasted images become follow-up
   * actions bound to the task's temp id; images are written to disk first (D-QE-1).
   */
  async enqueueCreate(input: OfflineCreateInput): Promise<OfflineCreateResult> {
    // i18n-ignore: an argument check the app's own UI cannot trigger
    if (!Number.isInteger(input.projectId) || input.projectId <= 0) throw new Error('A task needs a project')
    const fields = createFields(input.fields)

    const images = input.images ?? []
    if (images.length > MAX_QUEUED_IMAGES) throw new Error(t('system.offline.tooManyImages', { limit: MAX_QUEUED_IMAGES }))
    for (const image of images) {
      if (image.bytes.byteLength > MAX_QUEUED_IMAGE_BYTES) {
        throw new Error(t('system.offline.imageTooLarge', { name: image.name, limit: MAX_QUEUED_IMAGE_BYTES / 1024 / 1024 }))
      }
    }
    if (images.reduce((sum, image) => sum + image.bytes.byteLength, 0) > MAX_QUEUED_IMAGE_TOTAL_BYTES) {
      throw new Error(t('system.offline.imagesTooLarge', { limit: MAX_QUEUED_IMAGE_TOTAL_BYTES / 1024 / 1024 }))
    }

    const stored: Array<{ file: string; name: string; mime: string; inline: boolean }> = []
    try {
      for (const image of images) {
        stored.push({
          file: await this.files.save(image.bytes),
          name: sanitizeAttachmentFileName(image.name, 'image'),
          mime: IMAGE_MIME.test(image.mime) ? image.mime : 'application/octet-stream',
          inline: image.inline !== false,
        })
      }
    } catch (err) {
      await Promise.all(stored.map((s) => this.files.remove(s.file).catch(() => {})))
      throw err
    }

    const tempId = this.data.lastTempId - 1
    this.data.lastTempId = tempId
    const create: CreateAction = {
      // The follow-ups below carry no title of their own: summaries name them after the create, so a
      // rename that folds into the create is reflected there too.
      ...this.stamp({ title: fields.title as string }),
      type: 'create',
      tempId,
      projectId: input.projectId,
      fields,
      ...(input.done ? { done: true } : {}),
    }

    const added: QueuedAction[] = [create]
    const seen = new Set<string>()
    for (const label of input.labels ?? []) {
      const key = label.id !== undefined ? `id:${label.id}` : `title:${(label.title ?? '').trim().toLowerCase()}`
      if ((label.id === undefined && !label.title?.trim()) || seen.has(key)) continue
      seen.add(key)
      added.push({
        ...this.stamp(),
        type: 'add-label',
        taskId: tempId,
        labelId: label.id,
        labelTitle: label.title?.trim() || undefined,
      })
    }
    for (const s of stored) {
      added.push({
        ...this.stamp(),
        type: 'upload-attachment',
        taskId: tempId,
        file: s.file,
        name: s.name,
        mime: s.mime,
        ...(s.inline ? { addImageToken: true } : {}),
      })
    }

    this.data.actions = [...this.data.actions, ...added]
    await this.commit()
    return { actionId: create.id, tempId, pendingId: pendingIdFor(create.id) }
  }

  /**
   * Queue the upload of one file or pasted image to a task that already exists (or is itself still
   * queued): the follow-up of a create whose upload call could not reach the server. The bytes are
   * written to disk first.
   */
  async enqueueUpload(
    ref: number | string,
    image: OfflineImageInput,
    options: { addImageToken?: boolean; title?: string } = {}
  ): Promise<OfflineEnqueueResult> {
    const taskId = this.requireTask(ref)
    if (this.data.actions.some((a) => a.type === 'delete' && a.taskId === taskId && !this.held.has(a.id))) {
      return { actionId: '', taskId, folded: true }
    }
    if (image.bytes.byteLength > MAX_QUEUED_IMAGE_BYTES) {
      throw new Error(t('system.offline.imageTooLarge', { name: image.name, limit: MAX_QUEUED_IMAGE_BYTES / 1024 / 1024 }))
    }
    const file = await this.files.save(image.bytes)
    const action: UploadAttachmentAction = {
      ...this.stamp(options.title ? { title: options.title } : {}),
      type: 'upload-attachment',
      taskId,
      file,
      name: sanitizeAttachmentFileName(image.name, 'image'),
      mime: IMAGE_MIME.test(image.mime) ? image.mime : 'application/octet-stream',
      ...(options.addImageToken ? { addImageToken: true } : {}),
    }
    const heldAt = this.data.actions.findIndex((a) => a.type === 'delete' && a.taskId === taskId && this.held.has(a.id))
    this.data.actions =
      heldAt === -1
        ? [...this.data.actions, action]
        : [...this.data.actions.slice(0, heldAt), action, ...this.data.actions.slice(heldAt)]
    await this.commit()
    return { actionId: action.id, taskId, folded: false }
  }

  /**
   * Take a queued change back out (the undo of a queued completion). Resolves to true when the
   * change never has to reach the server; false means nothing was queued for those keys or it is
   * being sent right now, and the caller queues the opposite change instead.
   */
  async cancelChange(ref: number | string, keys: readonly string[]): Promise<boolean> {
    const taskId = this.resolveTaskRef(ref)
    if (taskId === null) return false
    const outcome = cancelPatchKeys(this.data.actions, taskId, keys, this.inFlightId)
    if (!outcome.cancelled && outcome.removed.length === 0) return false
    this.data.actions = outcome.actions
    await this.commit(outcome.removed)
    return outcome.cancelled
  }

  /**
   * Remove pending actions the user no longer wants. Removing a create removes what depends on it
   * (every change folded onto or queued after it for its temp id). The action being sent right now
   * is already on the wire and stays. A completion whose first half turned the task's repeat off
   * (cross-app semantics 21.13) leaves the change that turns it on again.
   */
  async discardPending(ids: readonly string[]): Promise<number> {
    const wanted = new Set(ids)
    const roots = this.data.actions.filter((a) => wanted.has(a.id) && a.id !== this.inFlightId && !this.held.has(a.id))
    const doomed = new Set(roots.map((a) => a.id))
    for (const a of roots) {
      if (a.type === 'create') {
        for (const d of this.data.actions) {
          const relatesToIt = (d.type === 'add-relation' || d.type === 'remove-relation') && d.otherTaskId === a.tempId
          if ((hasTaskId(d) && d.taskId === a.tempId) || relatesToIt) doomed.add(d.id)
        }
      }
    }
    const removed = this.data.actions.filter((a) => doomed.has(a.id))
    if (removed.length === 0) return 0
    this.data.actions = this.data.actions.flatMap((a) => {
      if (!doomed.has(a.id)) return [a]
      if (a.type !== 'update' || !a.repeatOff) return []
      const { completedDue: _due, baseDescription: _base, unanswered: _unanswered, repeatOff, ...rest } = a
      return [{ ...rest, patch: { ...repeatOff } }]
    })
    await this.commit(removed)
    return removed.length
  }

  /**
   * Put failed actions back in the queue, with a fresh attempt count, in their original order. An
   * action that failed together with others (a create and what depended on it) comes back together.
   */
  async retryFailed(ids?: readonly string[]): Promise<number> {
    const picked = this.pickFailed(ids)
    if (picked.length === 0) return 0
    const pickedIds = new Set(picked.map((f) => f.id))
    this.data.failed = this.data.failed.filter((f) => !pickedIds.has(f.id))
    const revived = picked.map((f): QueuedAction => ({ ...f.action, attempts: 0 }))
    this.data.actions = [...this.data.actions, ...revived]
      .map((action, index) => ({ action, index }))
      .sort((a, b) => (a.action.createdAt < b.action.createdAt ? -1 : a.action.createdAt > b.action.createdAt ? 1 : a.index - b.index))
      .map((entry) => entry.action)
    await this.commit()
    return revived.length
  }

  async discardFailed(ids?: readonly string[]): Promise<number> {
    const picked = this.pickFailed(ids)
    if (picked.length === 0) return 0
    const pickedIds = new Set(picked.map((f) => f.id))
    this.data.failed = this.data.failed.filter((f) => !pickedIds.has(f.id))
    await this.commit(picked.map((f) => f.action))
    return picked.length
  }

  private pickFailed(ids?: readonly string[]): FailedAction[] {
    if (!ids) return this.data.failed.slice()
    const wanted = new Set(ids)
    const groups = new Set<string>()
    for (const f of this.data.failed) if (wanted.has(f.id) && f.groupId) groups.add(f.groupId)
    return this.data.failed.filter((f) => wanted.has(f.id) || (f.groupId !== undefined && groups.has(f.groupId)))
  }

  // --- Account guard -------------------------------------------------------------------------

  /**
   * Record `owner` on pending and failed actions an older build queued without one, so a later
   * server switch can tell them apart. Returns how many were stamped. Not persisted by itself: the
   * next change to the queue saves it.
   */
  stampUnowned(owner: OfflineOwner): number {
    let stamped = 0
    const adopt = <T extends QueuedAction>(action: T): T => {
      if (action.owner) return action
      stamped++
      return { ...action, owner: { ...owner } }
    }
    this.data.actions = this.data.actions.map(adopt)
    this.data.failed = this.data.failed.map((f) => ({ ...f, action: adopt(f.action) }))
    if (stamped > 0) void this.store.save().catch(() => {})
    return stamped
  }

  /** Whether the action was queued for an account other than the one signed in now. */
  isForeign(action: QueuedAction, current: OfflineOwner | null = this.getOwner()): boolean {
    return !!current && !!action.owner && !isSameOwner(action.owner, current)
  }

  /**
   * Move every pending action that belongs to another server or user to the failed log as
   * `other-account` (so the user can discard them), together with the actions that depend on a
   * foreign create. Nothing is sent. Returns how many actions moved.
   */
  async failForeign(): Promise<number> {
    const current = this.getOwner()
    if (!current) return 0
    // The action being sent right now (or a held delete still being tried) is already on the wire; leave it to finish.
    const foreign = this.data.actions.filter((a) => a.id !== this.inFlightId && !this.held.has(a.id) && this.isForeign(a, current))
    if (foreign.length === 0) return 0

    const failedAt = this.now().toISOString()
    const doomed = new Set(foreign.map((a) => a.id))
    const entries: FailedAction[] = []
    for (const action of this.data.actions) {
      if (!doomed.has(action.id)) continue
      const server = action.owner?.server
      entries.push({
        id: action.id,
        action,
        error: server ? t('system.offline.otherAccountServer', { server }) : t('system.offline.otherAccountUnknown'),
        reason: 'other-account',
        failedAt,
      })
    }
    // What depends on a foreign create can never run either.
    for (const action of this.data.actions) {
      if (doomed.has(action.id) || !hasTaskId(action)) continue
      if (foreign.some((f) => f.type === 'create' && f.tempId === action.taskId)) {
        doomed.add(action.id)
        entries.push({ id: action.id, action, error: t('system.offline.otherAccount'), reason: 'other-account', failedAt })
      }
    }

    this.data.actions = this.data.actions.filter((a) => !doomed.has(a.id))
    this.data.failed = [...this.data.failed, ...entries]
    const pruned = this.pruneFailed()
    await this.commit(pruned)
    return entries.length
  }

  // --- Replay support ----------------------------------------------------------------------

  /** The action to send next, or null. The queue is replayed from the front, in order. */
  nextAction(): QueuedAction | null {
    return this.data.actions.find((a) => !this.held.has(a.id)) ?? null
  }

  /**
   * Mark an action as being sent. While it is, folds and cancels leave it alone and queue behind
   * it. Returns false when it is no longer queued (removed or folded since it was picked).
   */
  beginSend(id: string): boolean {
    if (!this.data.actions.some((a) => a.id === id)) return false
    this.inFlightId = id
    return true
  }

  endSend(): void {
    this.inFlightId = null
  }

  /** Still queued: the check before every request, so an action discarded mid-replay is not sent. */
  isQueued(id: string): boolean {
    return this.data.actions.some((a) => a.id === id)
  }

  getAction(id: string): QueuedAction | undefined {
    return this.data.actions.find((a) => a.id === id)
  }

  /** The server accepted the action (or it was already in effect). */
  async completeAction(id: string, result: { realId?: number; adopted?: boolean } = {}): Promise<void> {
    const index = this.data.actions.findIndex((a) => a.id === id)
    if (index === -1) return
    const action = this.data.actions[index]
    let actions = [...this.data.actions.slice(0, index), ...this.data.actions.slice(index + 1)]

    if (action.type === 'create-comment' && result.realId !== undefined) {
      actions = remapTempCommentId(actions, action.tempCommentId, result.realId)
      this.data.resolved[`comment:${action.tempCommentId}`] = result.realId
      this.trimResolved()
    }

    if (action.type === 'create' && result.realId !== undefined) {
      actions = remapTempId(actions, action.tempId, result.realId, typeof action.fields.title === 'string' ? action.fields.title : undefined)
      this.data.resolved[String(action.tempId)] = result.realId
      this.data.resolved[pendingIdFor(action.id)] = result.realId
      this.trimResolved()
      // What still has to be applied to the new task, in one update that runs next: a create has no
      // `done` field, and a task adopted from an earlier unconfirmed attempt may predate edits that
      // were folded into the create afterwards.
      const patch: Record<string, unknown> = result.adopted ? editsSinceSent(action) : {}
      if (action.done) patch.done = true
      if (Object.keys(patch).length > 0) {
        const followUp: UpdateAction = {
          ...this.stamp({ title: action.title }),
          type: 'update',
          taskId: result.realId,
          patch,
        }
        actions.splice(index, 0, followUp)
      }
      this.data.failed = this.data.failed.map((f) =>
        hasTaskId(f.action) && f.action.taskId === action.tempId ? { ...f, action: { ...f.action, taskId: result.realId! } as QueuedAction } : f
      )
    }

    this.data.actions = actions
    await this.commit([action])
  }

  /**
   * The server refused the action for good: move it to the failed log. When it is a create, the
   * actions that depend on it can never run and move with it, flagged as such.
   */
  async failAction(id: string, failure: FailureInfo): Promise<void> {
    const index = this.data.actions.findIndex((a) => a.id === id)
    if (index === -1) return
    const action = this.data.actions[index]
    const failedAt = this.now().toISOString()
    const entries: FailedAction[] = [{ id: action.id, action, error: failure.error, statusCode: failure.statusCode, reason: failure.reason, failedAt }]
    const doomed = new Set([action.id])

    if (action.type === 'create') {
      const title = typeof action.fields.title === 'string' ? action.fields.title : null
      for (const dependent of this.data.actions) {
        if (hasTaskId(dependent) && dependent.taskId === action.tempId) {
          doomed.add(dependent.id)
          entries.push({
            id: dependent.id,
            action: dependent,
            error: title === null ? t('system.offline.dependencyFailedUntitled') : t('system.offline.dependencyFailed', { title }),
            reason: 'dependency-failed',
            failedAt,
            groupId: action.id,
          })
        }
      }
      if (entries.length > 1) entries[0].groupId = action.id
    }

    this.data.actions = this.data.actions.filter((a) => !doomed.has(a.id))
    this.data.failed = [...this.data.failed, ...entries]
    const pruned = this.pruneFailed()
    await this.commit(pruned)
  }

  /** Count a replay that stopped on this action for a reason that is neither network nor auth. */
  async recordAttempt(id: string): Promise<number> {
    const index = this.data.actions.findIndex((a) => a.id === id)
    if (index === -1) return 0
    const attempts = this.data.actions[index].attempts + 1
    this.data.actions = this.data.actions.map((a, i) => (i === index ? { ...a, attempts } : a))
    await this.commit()
    return attempts
  }

  /** Persist progress inside an action (a resolved label id, "already uploaded"). */
  async patchAction(
    id: string,
    changes: { labelId?: number; uploaded?: boolean; maybeSent?: CreateAction['maybeSent'] | CreateCommentAction['maybeSent'] } & Partial<
      Pick<UpdateAction, 'patch' | 'completedDue' | 'baseDescription' | 'unanswered' | 'repeatOff'>
    >
  ): Promise<void> {
    const index = this.data.actions.findIndex((a) => a.id === id)
    if (index === -1) return
    this.data.actions = this.data.actions.map((a, i) => (i === index ? ({ ...a, ...changes } as QueuedAction) : a))
    await this.commit()
  }

  setReplaying(replaying: boolean): void {
    if (this.replaying === replaying) return
    this.replaying = replaying
    this.emit()
  }

  setAuthProblem(error: string | null): void {
    const next = error === null ? null : { error, since: this.authProblem?.since ?? this.now().toISOString() }
    if (next === null && this.authProblem === null) return
    this.authProblem = next
    this.emit()
  }

  // --- Housekeeping ------------------------------------------------------------------------

  /** Delete image files that no pending or failed action refers to. Run once after `load()`. */
  async sweepOrphans(): Promise<number> {
    const keep = new Set<string>()
    for (const a of this.data.actions) if (a.type === 'upload-attachment') keep.add(a.file)
    for (const f of this.data.failed) if (f.action.type === 'upload-attachment') keep.add(f.action.file)
    return this.files.sweep(keep)
  }

  /** Wait for every write started so far. Called before the app quits. */
  flush(): Promise<void> {
    return this.store.flush()
  }

  get hasUnsavedChanges(): boolean {
    return this.store.hasUnsavedChanges
  }

  private trimResolved(): void {
    const keys = Object.keys(this.data.resolved)
    for (const key of keys.slice(0, Math.max(0, keys.length - MAX_RESOLVED_IDS))) delete this.data.resolved[key]
  }

  /** Drop failed entries past the retention window or the cap. Returns the removed actions. */
  private pruneFailed(): QueuedAction[] {
    const cutoff = this.now().getTime() - FAILED_RETENTION_MS
    let kept = this.data.failed.filter((f) => Date.parse(f.failedAt) >= cutoff || Number.isNaN(Date.parse(f.failedAt)))
    if (kept.length > MAX_FAILED_ENTRIES) kept = kept.slice(kept.length - MAX_FAILED_ENTRIES)
    if (kept.length === this.data.failed.length) return []
    const keptIds = new Set(kept.map((f) => f.id))
    const removed = this.data.failed.filter((f) => !keptIds.has(f.id)).map((f) => f.action)
    this.data.failed = kept
    return removed
  }

  /** Announce the change, persist it, then delete the files of actions that left the queue. */
  private async commit(removed: readonly QueuedAction[] = []): Promise<void> {
    this.emit()
    await this.store.save()
    // Files go only after the queue file no longer refers to them: a crash in between leaves an
    // orphan (swept at startup), never an action whose file is gone.
    const doomed = removed.filter((a): a is UploadAttachmentAction => a.type === 'upload-attachment')
    await Promise.all(
      doomed.map((a) =>
        this.files.remove(a.file).catch((err) => console.warn('[offline-queue] could not delete', a.file, err instanceof Error ? err.message : err))
      )
    )
  }
}

/** The fields that differ between what an earlier attempt sent and what the create holds now, as a merge patch. */
function editsSinceSent(create: CreateAction): Record<string, unknown> {
  const sent = create.maybeSent
  if (!sent) return {}
  const patch: Record<string, unknown> = {}
  for (const key of new Set([...Object.keys(sent.fields), ...Object.keys(create.fields)])) {
    if (JSON.stringify(sent.fields[key]) !== JSON.stringify(create.fields[key])) patch[key] = create.fields[key] ?? null
  }
  if (sent.projectId !== create.projectId) patch.project_id = create.projectId
  return patch
}

/** Reduce create input to the writable fields that can be sent in a POST: no done, no project, no nulls. */
export function createFields(input: Record<string, unknown>): Record<string, unknown> {
  // i18n-ignore: an argument check the app's own UI cannot trigger
  if (typeof input.title !== 'string' || input.title.trim() === '') throw new Error('A task needs a title')
  const fields: Record<string, unknown> = { ...sanitizeTaskPatch(input) }
  delete fields.done
  delete fields.project_id
  for (const [key, value] of Object.entries(fields)) {
    if (value === null || value === undefined) delete fields[key]
  }
  return fields
}
