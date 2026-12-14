/**
 * Label order (docs/cross-app-semantics-v1.md section 26): how labels are ordered in the sidebar /
 * drawer, Settings, and label pickers. Vikunja has no position field on labels, so the order syncs
 * per account through the preferences carrier (`label_order` and `label_order.manual`). Android has
 * the same rules in `LabelOrder.kt`; both run the `labelOrder` vectors of
 * `test-fixtures/cross-app-semantics-v1.json`.
 *
 * Import-free on purpose, so every tsconfig can include it.
 */

export const LABEL_ORDER_KEYS = [
  'title',
  'title_desc',
  'newest',
  'oldest',
  'manual',
] as const

export type LabelOrderKey = (typeof LABEL_ORDER_KEYS)[number]

export const DEFAULT_LABEL_ORDER: LabelOrderKey = 'title'

export const LABEL_ORDER_KEY = 'label_order'
export const LABEL_ORDER_MANUAL_KEY = 'label_order.manual'

export function isLabelOrderKey(value: unknown): value is LabelOrderKey {
  return typeof value === 'string' && (LABEL_ORDER_KEYS as readonly string[]).includes(value)
}

/** A stored label order; anything this version does not know acts as the default (`title`). */
export function parseLabelOrder(value: unknown): LabelOrderKey {
  return isLabelOrderKey(value) ? value : DEFAULT_LABEL_ORDER
}

/** The value written for `label_order`: `null` for the default (`title`), else the key. */
export function labelOrderValueToWrite(order: LabelOrderKey): LabelOrderKey | null {
  return order === DEFAULT_LABEL_ORDER ? null : order
}

/**
 * Distinct positive whole label ids in stored order; duplicates and non-positive / non-integer
 * entries are ignored. Anything that is not an array reads as empty.
 */
export function readManualLabelOrder(value: unknown): number[] {
  if (!Array.isArray(value)) return []
  const seen = new Set<number>()
  const result: number[] = []
  for (const item of value) {
    if (typeof item === 'number' && Number.isSafeInteger(item) && item > 0 && !seen.has(item)) {
      seen.add(item)
      result.push(item)
    }
  }
  return result
}

/** Distinct positive whole ids ready to write, or `null` when empty. */
export function manualLabelOrderToWrite(ids: readonly number[]): number[] | null {
  const cleaned = readManualLabelOrder(ids)
  return cleaned.length > 0 ? cleaned : null
}

/** True for a key/value pair main may write for `label_order` or `label_order.manual`. */
export function isWritableLabelOrderPref(key: string, value: unknown): boolean {
  if (key === LABEL_ORDER_KEY) {
    return value === null || isLabelOrderKey(value)
  }
  if (key === LABEL_ORDER_MANUAL_KEY) {
    if (value === null) return true
    if (!Array.isArray(value)) return false
    const seen = new Set<number>()
    for (const item of value) {
      if (typeof item !== 'number' || !Number.isSafeInteger(item) || item <= 0 || seen.has(item)) {
        return false
      }
      seen.add(item)
    }
    return true
  }
  return false
}

/** Whether label rows can be dragged (and moved up/down): only in `manual` order (section 26.3). */
export function canReorderLabels(order: unknown): boolean {
  return parseLabelOrder(order) === 'manual'
}

// --- Comparing labels (section 26.2) ---------------------------------------------------------

export interface OrderableLabel {
  id: number
  title?: string | null
  created?: string | null
}

const NULL_DATE = '0001-01-01T00:00:00Z'
const NULL_DATE_MS = Date.parse(NULL_DATE)

function instant(value: string | null | undefined): number | null {
  if (typeof value !== 'string' || value === '' || value === NULL_DATE) return null
  const ms = Date.parse(value)
  return Number.isFinite(ms) && ms !== NULL_DATE_MS ? ms : null
}

/** Lowercase without locale rules, compared by UTF-16 code units (plain `<`). */
function compareTitles(a: OrderableLabel, b: OrderableLabel, desc = false): number {
  const left = (a.title ?? '').toLowerCase()
  const right = (b.title ?? '').toLowerCase()
  if (left === right) return 0
  const cmp = left < right ? -1 : 1
  return desc ? -cmp : cmp
}

/** Created dates; a missing, null-date or unreadable one comes last in both directions. */
function compareCreated(a: OrderableLabel, b: OrderableLabel, newestFirst: boolean): number {
  const left = instant(a.created)
  const right = instant(b.created)
  if (left === null || right === null) {
    if (left === right) return 0
    return left === null ? 1 : -1
  }
  return newestFirst ? right - left : left - right
}

const compareByTitleAsc = (a: OrderableLabel, b: OrderableLabel): number =>
  compareTitles(a, b, false) || a.id - b.id

/** A sorted copy of `labels` according to `order` (and `manualIds` when `order` is `manual`). */
export function sortLabels<T extends OrderableLabel>(
  labels: readonly T[],
  order: unknown,
  manualIds?: readonly unknown[] | null,
): T[] {
  const key = parseLabelOrder(order)
  if (key === 'manual') {
    const clean = readManualLabelOrder(manualIds)
    if (clean.length === 0) return [...labels].sort(compareByTitleAsc)
    const byId = new Map<number, T>()
    for (const label of labels) byId.set(label.id, label)
    const placed: T[] = []
    const placedIds = new Set<number>()
    for (const id of clean) {
      const found = byId.get(id)
      if (found) {
        placed.push(found)
        placedIds.add(id)
      }
    }
    const remaining = labels.filter((label) => !placedIds.has(label.id)).sort(compareByTitleAsc)
    return [...placed, ...remaining]
  }
  return [...labels].sort((a, b) => {
    switch (key) {
      case 'title':
        return compareTitles(a, b, false) || a.id - b.id
      case 'title_desc':
        return compareTitles(a, b, true) || a.id - b.id
      case 'newest':
        return compareCreated(a, b, true) || a.id - b.id
      case 'oldest':
        return compareCreated(a, b, false) || a.id - b.id
    }
  })
}
