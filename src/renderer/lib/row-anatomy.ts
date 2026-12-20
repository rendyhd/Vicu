// What a task row shows on its meta line depends on the view it is in (docs/design-system-v1.md,
// section 4): a row never repeats what the view already says. Pure rules; the React side is
// components/task-list/RowViewContext.tsx.

/** What the view around a row already says. Every field is optional; the default says nothing. */
export interface RowView {
  /** The row is listed inside this project (a project or the Inbox): no project on the row. */
  projectId?: number
  /** The row is listed under this label (a Tag view): that label is not repeated. */
  labelId?: number
  /**
   * The list mixes projects without a header per project (Search, a custom list): the row names its
   * project. Grouped lists leave this off because their group header says it; flat lists that roll
   * up child sections (like a project's Completed list) can pass `projectMeta` per row.
   */
  showProject?: boolean
  /**
   * What the rows show (a custom list's `row_fields`, cross-app semantics 3.8): `project`, `labels`,
   * `due`, `start`, `estimate`, `flag`, `notes`. Absent, rows show what they always did.
   */
  fields?: readonly string[]
  /**
   * The list is not filtered by Work and Personal (Search): a row the mode would not list names its
   * mode (cross-app semantics 22.4).
   */
  showWorkMark?: boolean
  /**
   * The rows are a project's Completed list (cross-app semantics 12.6): a done row shows the day it
   * was completed, as the Logbook groups it (`logbook.group`), in place of its due date and block.
   */
  doneDay?: boolean
  /**
   * The rows are the Logbook, grouped under the day of the completion: a done row shows the time of
   * the completion (`logbook.time`) in place of its due date and block, and its title is muted
   * without the strike (the filled check says it is done).
   */
  logbook?: boolean
  /**
   * The view never shows the Blocked mark (e.g. the Plan screen; cross-app semantics 3.10).
   */
  hideBlocked?: boolean
}

export const NO_ROW_VIEW: RowView = {}

/**
 * Whether a row shows a field. Without `fields` every usual field shows and the Pro extras (`start`,
 * `estimate`) do not; with them, exactly the listed ones.
 */
export function rowFieldShown(view: RowView, field: string): boolean {
  if (field === 'blocked' && view.hideBlocked) return false
  if (!view.fields) return field !== 'start' && field !== 'estimate'
  return view.fields.includes(field)
}

/** Where the project on a row comes from, if it shows at all. */
export type RowProjectSource = 'group' | 'lookup' | 'none'

export function rowProjectSource(taskProjectId: number, view: RowView, hasGroupProject: boolean): RowProjectSource {
  if (view.projectId !== undefined && view.projectId === taskProjectId) return 'none'
  if (hasGroupProject) return 'group'
  return view.showProject ? 'lookup' : 'none'
}

/** The labels a row shows: all of them, except the one the Tag view is already about. */
export function rowLabels<T extends { id: number }>(labels: readonly T[], view: RowView): T[] {
  return view.labelId === undefined ? [...labels] : labels.filter((label) => label.id !== view.labelId)
}

/** The checklist count of the meta line and its accessible name ("1 of 3"). */
export function checklistLabel(completed: number, total: number): string {
  return `${completed} of ${total}`
}
