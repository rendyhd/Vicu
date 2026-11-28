/**
 * Moves in an open card's subtask list (cross-app semantics 19.1 and 19.2). With done subtasks kept
 * at the end or hidden, the rows are shown in two parts (`doneLayout`); a row moves within its own
 * part, and the place it gets there is turned into a place in the whole order, next to the same
 * neighbour, which `planSubtaskMove` then writes.
 */

/**
 * Where subtask `id` goes in the whole order `orderIds` when it moves to index `to` of `part`
 * (the shown rows it is among). Null when it is not in `part`, `to` is outside it or nothing moves.
 */
export function moveTargetInOrder(orderIds: readonly number[], part: readonly number[], id: number, to: number): number | null {
  const from = part.indexOf(id)
  if (from < 0 || to < 0 || to >= part.length || from === to) return null
  const moved = part.filter((other) => other !== id)
  moved.splice(to, 0, id)
  const rest = orderIds.filter((other) => other !== id)
  const after = moved[to + 1]
  if (after !== undefined) {
    const at = rest.indexOf(after)
    return at < 0 ? null : at
  }
  const before = moved[to - 1]
  if (before === undefined) return null
  const at = rest.indexOf(before)
  return at < 0 ? null : at + 1
}

export type SubtaskStep = 'top' | 'up' | 'down' | 'bottom'

/** The index in `part` a step takes subtask `id` to, or null when it cannot go that way. */
export function stepTarget(part: readonly number[], id: number, step: SubtaskStep): number | null {
  const from = part.indexOf(id)
  if (from < 0) return null
  const to = step === 'top' ? 0 : step === 'up' ? from - 1 : step === 'down' ? from + 1 : part.length - 1
  if (to < 0 || to >= part.length || to === from) return null
  return to
}
