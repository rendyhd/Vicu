/**
 * Adding relations in a task's editor (docs/cross-app-semantics-v1.md section 3.10, "Editing").
 * Android has the same rules (`util/RelationPicking.kt`).
 *
 * This file imports nothing, so every tsconfig can include it.
 */

export const RELATION_KINDS = {
  SUBTASK: 'subtask',
  PARENTTASK: 'parenttask',
  RELATED: 'related',
  DUPLICATEOF: 'duplicateof',
  DUPLICATES: 'duplicates',
  BLOCKING: 'blocking',
  BLOCKED: 'blocked',
  PRECEDES: 'precedes',
  FOLLOWS: 'follows',
  COPIEDFROM: 'copiedfrom',
  COPIEDTO: 'copiedto',
} as const

const K = RELATION_KINDS

/** The kinds a person adds in the editor, in the order the sheet and the popover offer them. */
export const PICKABLE_KINDS: readonly string[] = [K.BLOCKED, K.BLOCKING, K.RELATED, K.PRECEDES, K.FOLLOWS, K.DUPLICATEOF, K.DUPLICATES]

/** The kinds the editor lists, in this order; subtasks have a list of their own. */
export const SHOWN_KINDS: readonly string[] = [...PICKABLE_KINDS, K.PARENTTASK, K.COPIEDFROM, K.COPIEDTO]

/** The kind the server adds on the other task. */
export const INVERSE_KIND: Readonly<Record<string, string>> = {
  [K.SUBTASK]: K.PARENTTASK,
  [K.PARENTTASK]: K.SUBTASK,
  [K.RELATED]: K.RELATED,
  [K.DUPLICATEOF]: K.DUPLICATES,
  [K.DUPLICATES]: K.DUPLICATEOF,
  [K.BLOCKING]: K.BLOCKED,
  [K.BLOCKED]: K.BLOCKING,
  [K.PRECEDES]: K.FOLLOWS,
  [K.FOLLOWS]: K.PRECEDES,
  [K.COPIEDFROM]: K.COPIEDTO,
  [K.COPIEDTO]: K.COPIEDFROM,
}

export type RelationRefusal = 'self' | 'already' | 'loop'

export interface RelatedTask {
  id: number
  related_tasks?: Record<string, ReadonlyArray<{ id: number }> | null | undefined> | null
}

function idsOf(task: RelatedTask, kind: string): number[] {
  const entries = task.related_tasks?.[kind]
  return Array.isArray(entries) ? entries.map((entry) => entry.id) : []
}

/**
 * Why `candidateId` cannot be added to `task` as `kind`, or null: the task itself, one it already has
 * that relation with, or a loop (blocked by a task it is blocking, or blocking one it waits on).
 */
export function relationRefusal(task: RelatedTask, candidateId: number, kind: string): RelationRefusal | null {
  if (candidateId === task.id) return 'self'
  if (idsOf(task, kind).includes(candidateId)) return 'already'
  if (kind === K.BLOCKED && idsOf(task, K.BLOCKING).includes(candidateId)) return 'loop'
  if (kind === K.BLOCKING && idsOf(task, K.BLOCKED).includes(candidateId)) return 'loop'
  return null
}

export interface RelationWrite {
  taskId: number
  kind: string
  otherId: number
}

/** "A blocking B" is written as "B blocked by A", so it takes the queued Blocked by path. */
export function relationWrite(taskId: number, kind: string, otherId: number): RelationWrite {
  return kind === K.BLOCKING ? { taskId: otherId, kind: K.BLOCKED, otherId: taskId } : { taskId, kind, otherId }
}

/**
 * The groups the editor lists: `SHOWN_KINDS` in order, then kinds this version does not know; never
 * subtasks, never an empty group, never a kind in `leaveOut` (Blocked by while Pro's After holds it).
 */
export function relationGroups<T>(
  relations: Readonly<Record<string, readonly T[] | null | undefined>> | null | undefined,
  leaveOut: ReadonlySet<string> = new Set(),
): Array<{ kind: string; tasks: T[] }> {
  const groups: Array<{ kind: string; tasks: T[] }> = []
  const add = (kind: string) => {
    const tasks = relations?.[kind]
    if (kind === K.SUBTASK || leaveOut.has(kind) || !Array.isArray(tasks) || tasks.length === 0) return
    groups.push({ kind, tasks: [...tasks] })
  }
  for (const kind of SHOWN_KINDS) add(kind)
  for (const kind of Object.keys(relations ?? {}).sort()) if (!SHOWN_KINDS.includes(kind)) add(kind)
  return groups
}
