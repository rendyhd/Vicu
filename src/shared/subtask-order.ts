/**
 * Subtask lists (docs/cross-app-semantics-v1.md section 19): the order is the subtasks' positions in
 * the parent project's order view, which everyone on a shared project reads; where done subtasks
 * show is the account's `subtask_done.<taskId>`; the add field also finds subtasks. Version 1 kept
 * the order in the account's `subtask_order.<taskId>`, which is still read until the next move.
 * Android has the same rules (`SubtaskOrder`); both run the `subtaskOrder` vectors of the contract
 * fixture.
 *
 * This file stays free of imports so any tsconfig can include it.
 */

/** The distance between two subtasks when a list is renumbered (section 19.1). */
export const SUBTASK_POSITION_STEP = 65536
/** Neighbours closer than this leave no room between them. */
const MIN_GAP = 1

// --- Order view ---------------------------------------------------------------------------------

export interface OrderViewCandidate {
  id: number
  view_kind?: unknown
  position?: unknown
}

function viewKind(view: OrderViewCandidate): string {
  const kind = view.view_kind
  if (kind === 'table' || kind === 2) return 'table'
  if (kind === 'list' || kind === 0) return 'list'
  return typeof kind === 'string' ? kind : ''
}

/** The project's order view: its first table view, else its first list view, else null. */
export function orderViewOf(views: readonly OrderViewCandidate[]): number | null {
  const ranked = [...views].sort((a, b) => {
    const pa = typeof a.position === 'number' ? a.position : 0
    const pb = typeof b.position === 'number' ? b.position : 0
    return pa - pb || a.id - b.id
  })
  return ranked.find((view) => viewKind(view) === 'table')?.id
    ?? ranked.find((view) => viewKind(view) === 'list')?.id
    ?? null
}

// --- Sorting ------------------------------------------------------------------------------------

/** A position that counts: a finite number above 0. Anything else is no position. */
export function hasSubtaskPosition(position: unknown): position is number {
  return typeof position === 'number' && Number.isFinite(position) && position > 0
}

/**
 * The subtasks in the order of section 19.1: those with a position by position (equal positions
 * keep the server's order), then those without one in the server's order. `items` is the server's
 * order.
 */
export function sortByPosition<T>(items: readonly T[], positionOf: (item: T) => unknown): T[] {
  const indexed = items.map((item, index) => ({ item, index, position: positionOf(item) }))
  const placed = indexed.filter((entry) => hasSubtaskPosition(entry.position))
  const rest = indexed.filter((entry) => !hasSubtaskPosition(entry.position))
  placed.sort((a, b) => (a.position as number) - (b.position as number) || a.index - b.index)
  return [...placed, ...rest].map((entry) => entry.item)
}

// --- Version 1: the account's `subtask_order.<taskId>` ------------------------------------------

export function subtaskOrderKey(taskId: number): string {
  return `subtask_order.${taskId}`
}

/** The ids a version 1 entry holds; anything else acts as no entry. */
export function readSubtaskOrder(value: unknown): number[] {
  return Array.isArray(value) ? value.filter((id): id is number => typeof id === 'number') : []
}

/** Whether a version 1 entry still orders the list. */
export function hasLegacyOrder(value: unknown): boolean {
  return readSubtaskOrder(value).length > 0
}

/** Version 1: ids listed first, in the listed order; the others follow as they came. */
export function sortSubtasks<T extends { id: number }>(items: readonly T[], order: readonly number[]): T[] {
  if (order.length === 0) return [...items]
  const place = new Map(order.map((id, index) => [id, index]))
  const rank = (item: T) => place.get(item.id) ?? Number.MAX_SAFE_INTEGER
  return [...items].sort((a, b) => rank(a) - rank(b))
}

/**
 * The order a list is shown in: the version 1 entry while it holds ids, else the positions.
 * `items` is the server's order.
 */
export function orderSubtasks<T extends { id: number }>(
  items: readonly T[],
  positionOf: (item: T) => unknown,
  legacyValue: unknown,
): T[] {
  const legacy = readSubtaskOrder(legacyValue)
  return legacy.length > 0 ? sortSubtasks(items, legacy) : sortByPosition(items, positionOf)
}

// --- Moving -------------------------------------------------------------------------------------

/** A subtask as shown, in order. `elsewhere`: it is in another project than its parent. */
export interface ShownSubtask {
  id: number
  position: number | null
  elsewhere?: boolean
}

export interface SubtaskWrite {
  id: number
  position: number
}

export interface SubtaskOrderPlan {
  /** The ids in their new order. */
  order: number[]
  /** The positions to write, one at a time, in this order. Empty when nothing changes. */
  writes: SubtaskWrite[]
  /** Whether the version 1 entry is to be written `null` after the writes. */
  clearLegacy: boolean
}

/** Every subtask in the parent's project, in `order`, at 65536 times its place counted from 1. */
export function renumberSubtasks(list: readonly ShownSubtask[], legacy = false): SubtaskOrderPlan {
  const writes: SubtaskWrite[] = []
  for (const item of list) {
    if (item.elsewhere) continue
    writes.push({ id: item.id, position: SUBTASK_POSITION_STEP * (writes.length + 1) })
  }
  return { order: list.map((item) => item.id), writes, clearLegacy: legacy }
}

/**
 * Moving subtask `id` so that it ends up at index `to` of the list. Null when it cannot move: not
 * listed, in another project, or `to` outside the list. One position when there is room, the whole
 * list renumbered when there is not or while the version 1 entry orders the list.
 */
export function planSubtaskMove(
  list: readonly ShownSubtask[],
  id: number,
  to: number,
  legacy = false,
): SubtaskOrderPlan | null {
  const from = list.findIndex((item) => item.id === id)
  if (from < 0 || to < 0 || to >= list.length) return null
  const moving = list[from]!
  if (moving.elsewhere) return null
  const next = [...list]
  next.splice(from, 1)
  next.splice(to, 0, moving)
  if (from === to) return { order: next.map((item) => item.id), writes: [], clearLegacy: false }
  if (legacy) return renumberSubtasks(next, true)

  const above = to > 0 ? next[to - 1]! : null
  const below = to < next.length - 1 ? next[to + 1]! : null
  let position: number | null = null
  if (above && below) {
    if (hasSubtaskPosition(above.position) && hasSubtaskPosition(below.position)
      && below.position - above.position >= MIN_GAP) {
      position = (above.position + below.position) / 2
    }
  } else if (below) {
    if (hasSubtaskPosition(below.position) && below.position >= MIN_GAP) position = below.position / 2
  } else if (above) {
    if (hasSubtaskPosition(above.position)) position = above.position + SUBTASK_POSITION_STEP
  }
  if (position === null) return renumberSubtasks(next, false)
  return { order: next.map((item) => item.id), writes: [{ id, position }], clearLegacy: false }
}

/**
 * Sort A to Z: the list renumbered by title, `compare` being the reader's locale comparison that
 * ignores case and accents; equal titles keep their order.
 */
export function planSortAZ<T extends ShownSubtask & { title: string }>(
  list: readonly T[],
  compare: (a: string, b: string) => number,
  legacy = false,
): SubtaskOrderPlan {
  const sorted = list
    .map((item, index) => ({ item, index }))
    .sort((a, b) => compare(a.item.title, b.item.title) || a.index - b.index)
    .map((entry) => entry.item)
  return renumberSubtasks(sorted, legacy)
}

/** Done to the end: the open subtasks in their order, then the done ones in theirs, renumbered. */
export function planDoneToEnd<T extends ShownSubtask & { done: boolean }>(
  list: readonly T[],
  legacy = false,
): SubtaskOrderPlan {
  return renumberSubtasks([...list.filter((item) => !item.done), ...list.filter((item) => item.done)], legacy)
}

/** The comparison Sort A to Z uses where `Intl` is there: the locale's, ignoring case and accents. */
export function titleCompare(locale?: string): (a: string, b: string) => number {
  return (a, b) => a.localeCompare(b, locale, { sensitivity: 'base' })
}

// --- Done subtasks (section 19.2) ---------------------------------------------------------------

export type SubtaskDoneSetting = 'end' | 'hide'

export function subtaskDoneKey(taskId: number): string {
  return `subtask_done.${taskId}`
}

/** `"end"` or `"hide"`; anything else is the default, done subtasks in their place. */
export function readSubtaskDone(value: unknown): SubtaskDoneSetting | null {
  return value === 'end' || value === 'hide' ? value : null
}

export interface DoneLayout {
  /** The rows shown first, in order: everything for the default, else the open ones and `held`. */
  main: number[]
  /** The done rows that go after: under the Done heading (`end`) or behind the line (`hide`). */
  rest: number[]
}

/**
 * Where the rows of a list go. `items` is in order; `held` are the ids that became done while the
 * list was on screen, which keep their place until it is opened again.
 */
export function doneLayout(
  items: readonly { id: number; done: boolean }[],
  setting: unknown,
  held: Iterable<number> = [],
): DoneLayout {
  if (readSubtaskDone(setting) === null) return { main: items.map((item) => item.id), rest: [] }
  const keep = new Set(held)
  const main: number[] = []
  const rest: number[] = []
  for (const item of items) (item.done && !keep.has(item.id) ? rest : main).push(item.id)
  return { main, rest }
}

// --- Finding (section 19.3) ---------------------------------------------------------------------

/** How many matches the add field lists. */
export const SUBTASK_FIND_LIMIT = 5

/** Text folded for finding: decomposed, combining marks dropped, lower case without a locale. */
export function foldForFind(text: string): string {
  return text.normalize('NFKD').replace(/\p{M}+/gu, '').toLowerCase()
}

/**
 * The subtasks whose title contains `text` (trimmed, folded): open ones first, then done ones, each
 * in the list's order, at most `limit`. Nothing for text without a character that is not a space.
 */
export function findSubtasks(
  items: readonly { id: number; title: string; done: boolean }[],
  text: string,
  limit: number = SUBTASK_FIND_LIMIT,
): number[] {
  const needle = foldForFind(text.trim())
  if (needle.length === 0) return []
  const hits = items.filter((item) => foldForFind(item.title).includes(needle))
  return [...hits.filter((item) => !item.done), ...hits.filter((item) => item.done)]
    .slice(0, limit)
    .map((item) => item.id)
}

/** Every subtask that matches, in the list's order (the desktop's Find). */
export function filterSubtasks<T extends { title: string }>(items: readonly T[], text: string): T[] {
  const needle = foldForFind(text.trim())
  if (needle.length === 0) return [...items]
  return items.filter((item) => foldForFind(item.title).includes(needle))
}

/** `ids` with `id` moved `delta` places, or null when it cannot go there. */
export function movedId(ids: readonly number[], id: number, delta: number): number[] | null {
  const from = ids.indexOf(id)
  const to = from + delta
  if (from < 0 || to < 0 || to >= ids.length) return null
  const next = [...ids]
  next.splice(from, 1)
  next.splice(to, 0, id)
  return next
}
