import type { OfflineFailureReason } from '../../shared/offline-queue-types'
import type { PlainRepeat, RepeatUndo } from './completed-repeats'
import type { OfflineOwner } from './owner'

/**
 * The queue stores intent as merge patches, never full task snapshots (D-SYNC-2): replaying a
 * snapshot taken hours ago would overwrite whatever other devices changed since.
 *
 * Every task id in an action is a number. A task created offline has a negative temp id until its
 * create replays; the replay then rewrites the temp id in every later action (see
 * `remapTempId`).
 */

interface ActionBase {
  id: string
  createdAt: string
  /** Replays that stopped on this action with an error that is neither network nor auth. */
  attempts: number
  /** Task title for the summary line; display only. */
  title?: string
  /**
   * The server (and user, when known) the action was created for. The replay refuses to send an
   * action to a different account; missing on actions an older build queued until they are adopted.
   */
  owner?: OfflineOwner
}

export interface CreateAction extends ActionBase {
  type: 'create'
  /** Negative; what every dependent action uses as `taskId` until the create replays. */
  tempId: number
  projectId: number
  /** Writable task fields exactly as they will be sent: title, description, due_date, priority, ... */
  fields: Record<string, unknown>
  /** Completed before it reached the server (a create has no `done` field, so a follow-up update sets it). */
  done?: boolean
  /**
   * A replay sent this create and got a timeout, a reset or a 500: the server may have created the
   * task anyway. This is what that attempt sent. The next attempt looks for a task like it before
   * posting again, so a retry cannot duplicate it, and applies whatever was edited since.
   */
  maybeSent?: { projectId: number; fields: Record<string, unknown> }
}

export interface UpdateAction extends ActionBase {
  type: 'update'
  taskId: number
  /** A `TaskPatch`: complete = `{ done }`, schedule = `{ due_date }`, clear date = `{ due_date: null }`. */
  patch: Record<string, unknown>
  /**
   * Set with `patch.done === true` when the app held the task as repeating: the due date it completed
   * (`null` for none). The replay reads the task first and sends the completion only when the server
   * still holds that occurrence (cross-app semantics 7.5). Missing: sent as before.
   */
  completedDue?: string | null
  /**
   * Set while `patch` holds `description` and the edit knew the description it started from (the
   * base, as the server stored it). The replay reads the task first and keeps both versions when the
   * server's notes changed since (description format, "Notes changed in two places"). When edits fold
   * into one action the first base stays. Missing: sent as it is.
   */
  baseDescription?: string
  /**
   * With a completion: an earlier attempt may have reached the server without an answer, so an
   * occurrence that is completed already was completed here and Pro's repeat rule follows it
   * (cross-app semantics 21.13).
   */
  unanswered?: boolean
  /**
   * With a completion: the repeat an earlier attempt turned off, because Pro's rule ends it here,
   * before the completion itself got through. Taking the completion back turns it on again.
   */
  repeatOff?: PlainRepeat
  /**
   * With `patch.done === false`: the completion of a repeating task it undoes. The replay reads the
   * task and puts back what that completion changed (completed-repeats.ts). Such an action stays by
   * itself: a later completion queues behind it, and later edits fold into it.
   */
  repeatUndo?: RepeatUndo
}

export interface DeleteAction extends ActionBase {
  type: 'delete'
  taskId: number
}

export interface AddLabelAction extends ActionBase {
  type: 'add-label'
  taskId: number
  /** Known label id, or filled in on replay after the label was looked up / created by title. */
  labelId?: number
  /** Looked up (case-insensitive) or created on replay when `labelId` is missing. */
  labelTitle?: string
}

export interface RemoveLabelAction extends ActionBase {
  type: 'remove-label'
  taskId: number
  labelId: number
}

export interface UploadAttachmentAction extends ActionBase {
  type: 'upload-attachment'
  taskId: number
  /** File name inside the offline attachments folder, never a path. */
  file: string
  /** Display name sent with the upload. */
  name: string
  mime: string
  /** Append the `[[image:N]]` token for this upload to the task description once it is uploaded. */
  addImageToken?: boolean
  /** The upload request already succeeded; a retry must not upload the file again. */
  uploaded?: boolean
}

/** Assign a user to a task (cross-app semantics 9.6). Never a field of a task patch. */
export interface AddAssigneeAction extends ActionBase {
  type: 'add-assignee'
  taskId: number
  userId: number
  /** For the summary line only. */
  username?: string
}

export interface RemoveAssigneeAction extends ActionBase {
  type: 'remove-assignee'
  taskId: number
  userId: number
  username?: string
}

/** A comment written while the server could not be reached. */
export interface CreateCommentAction extends ActionBase {
  type: 'create-comment'
  taskId: number
  /** Negative; what queued edits and deletes of this comment use until the create replays. */
  tempCommentId: number
  /** The comment HTML exactly as it will be sent (section 9.5). */
  comment: string
  /**
   * A replay sent this create and got a timeout, a reset or a 500: the server may have stored it.
   * The next attempt looks for the comment before posting again, so a retry cannot duplicate it.
   */
  maybeSent?: boolean
}

export interface UpdateCommentAction extends ActionBase {
  type: 'update-comment'
  taskId: number
  /** A real comment id, or the temp id of a create that was already being sent. */
  commentId: number
  comment: string
}

export interface DeleteCommentAction extends ActionBase {
  type: 'delete-comment'
  taskId: number
  commentId: number
}

export type CommentAction = CreateCommentAction | UpdateCommentAction | DeleteCommentAction

/**
 * A relation between two tasks, Pro's "after" (`blocked`, cross-app semantics 21.2 and decision 24).
 * Either id may be a temp id of a create still in the queue; the replay rewrites both.
 */
export interface AddRelationAction extends ActionBase {
  type: 'add-relation'
  taskId: number
  otherTaskId: number
  /** Vikunja's relation kind, such as `blocked`. */
  kind: string
}

export interface RemoveRelationAction extends ActionBase {
  type: 'remove-relation'
  taskId: number
  otherTaskId: number
  kind: string
}

export type QueuedAction =
  | CreateAction
  | UpdateAction
  | DeleteAction
  | AddLabelAction
  | RemoveLabelAction
  | UploadAttachmentAction
  | AddAssigneeAction
  | RemoveAssigneeAction
  | CreateCommentAction
  | UpdateCommentAction
  | DeleteCommentAction
  | AddRelationAction
  | RemoveRelationAction

export type DependentAction = Exclude<QueuedAction, CreateAction>

export interface FailedAction {
  /** The failed action's own id. */
  id: string
  action: QueuedAction
  error: string
  statusCode?: number
  reason: OfflineFailureReason
  failedAt: string
  /** Shared by a create and the actions that could not run because it failed. */
  groupId?: string
}

/** The persisted queue file. */
export interface QueueData {
  version: 1
  actions: QueuedAction[]
  failed: FailedAction[]
  /**
   * Temp id (as a string) and `pending_<actionId>` -> real id for creates that replayed, so a
   * window that still holds the temp id can keep acting on the task. Capped.
   */
  resolved: Record<string, number>
  /** The most negative temp id handed out; temp ids only ever count down, across restarts. */
  lastTempId: number
}

export const MAX_RESOLVED_IDS = 500
export const PENDING_ID_PREFIX = 'pending_'

export function pendingIdFor(createActionId: string): string {
  return `${PENDING_ID_PREFIX}${createActionId}`
}

/** The actions that carry a `taskId`, that is, everything except a create. */
export function hasTaskId(action: QueuedAction): action is DependentAction {
  return action.type !== 'create'
}

export function emptyQueueData(): QueueData {
  return { version: 1, actions: [], failed: [], resolved: {}, lastTempId: 0 }
}
