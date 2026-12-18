// The priority mark: the dot of design-tokens-v1.json `priority` (design system, section 3), drawn the
// same way in the main window (PriorityMark.tsx) and in Quick View (a string of SVG). Pure: no DOM, no
// Electron.
//
// Priority 0 shows nothing. 1 to 5 are a dot of one size in the colour of the level, with a 1 px edge
// drawn inside it. The levels differ in colour only, so the mark always has a text name (the same
// spoken names as Android) and stands beside that name wherever a priority is picked.

export type PriorityRole = 'priority.low' | 'priority.medium' | 'priority.high' | 'priority.urgent'

export interface PriorityMarkSpec {
  role: PriorityRole
  /** The CSS variable of the role (tokens.css): the colour of the priority's name as text. */
  cssVar: string
  /** The CSS variables of the dot and of its edge. Never text. */
  fillVar: string
  rimVar: string
  /** The spoken name. */
  name: string
}

function level(name: string, key: 'low' | 'medium' | 'high' | 'urgent'): PriorityMarkSpec {
  return { role: `priority.${key}`, cssVar: `--priority-${key}`, fillVar: `--priority-dot-${key}`, rimVar: `--priority-rim-${key}`, name }
}

const LEVELS: Record<number, PriorityMarkSpec> = {
  1: level('Low priority', 'low'),
  2: level('Medium priority', 'medium'),
  3: level('High priority', 'high'),
  4: level('Urgent priority', 'urgent'),
  5: level('Do now priority', 'urgent'),
}

/** The mark of a priority, or null when nothing is shown (0, out of range, not a whole number). */
export function priorityMark(priority: number | null | undefined): PriorityMarkSpec | null {
  if (typeof priority !== 'number' || !Number.isInteger(priority)) return null
  return LEVELS[priority] ?? null
}

/** The side of the square viewBox the dot stands in the middle of, as large as an icon in a picker. */
export const PRIORITY_MARK_VIEWBOX = 14
/** The dot's diameter and the width of its edge. */
export const PRIORITY_DOT_SIZE = 8
export const PRIORITY_DOT_RIM = 1

/** The circle of the dot: its edge is a stroke that stays inside the diameter. */
export const PRIORITY_DOT = {
  cx: PRIORITY_MARK_VIEWBOX / 2,
  cy: PRIORITY_MARK_VIEWBOX / 2,
  r: (PRIORITY_DOT_SIZE - PRIORITY_DOT_RIM) / 2,
} as const

/**
 * The mark as an SVG string for pages without React (Quick View). The svg has role="img" and the
 * spoken name; it is empty for a priority that shows nothing. Only fixed values go into the string.
 */
export function priorityMarkSvg(priority: number | null | undefined, sizePx = 14, name?: string): string {
  const spec = priorityMark(priority)
  if (!spec) return ''
  const size = Math.round(sizePx)
  // The spoken name: the caller's (its catalog's, in the language shown), else the English one.
  const spoken = (name ?? spec.name).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" ` +
    `viewBox="0 0 ${PRIORITY_MARK_VIEWBOX} ${PRIORITY_MARK_VIEWBOX}" ` +
    `role="img" aria-label="${spoken}" data-priority-mark="dot">` +
    `<circle cx="${PRIORITY_DOT.cx}" cy="${PRIORITY_DOT.cy}" r="${PRIORITY_DOT.r}" ` +
    `fill="var(${spec.fillVar})" stroke="var(${spec.rimVar})" stroke-width="${PRIORITY_DOT_RIM}"/></svg>`
  )
}
