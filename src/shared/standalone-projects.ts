/**
 * Standalone lists (docs/cross-app-semantics-v1.md section 25): projects whose tasks stay out of
 * passive views unless explicitly pulled out by a due date, time block, reminder, tag, or a custom
 * list that asks for them. Synced per account (`standalone.project.<id>`). Android has the same
 * rules in `StandaloneProjectsRules.kt`; both run the `standaloneProjects` vectors of
 * `test-fixtures/cross-app-semantics-v1.json`.
 *
 * Only imports `custom-list-rule.ts`, a sibling module, so every tsconfig can include it.
 */

import { ruleHasPositiveField } from './custom-list-rule'

// --- Keys and values (section 25.1) -----------------------------------------------------------

const STANDALONE_PROJECT_PREFIX = 'standalone.project.'

/** The synced key of a project's own standalone entry. */
export function standaloneProjectKey(projectId: number): string {
  return `${STANDALONE_PROJECT_PREFIX}${projectId}`
}

/** The project id of a `standalone.project.<id>` key, or null for any other key. */
export function standaloneProjectIdOfKey(key: string): number | null {
  if (!key.startsWith(STANDALONE_PROJECT_PREFIX)) return null
  const rest = key.slice(STANDALONE_PROJECT_PREFIX.length)
  if (!/^[1-9][0-9]*$/.test(rest)) return null
  const id = Number(rest)
  return Number.isSafeInteger(id) ? id : null
}

/** A project's own entry: `true` (standalone), `false` (normal), anything else is no entry. */
export function readStandaloneProjectEntry(value: unknown): boolean | null {
  return value === true || value === false ? value : null
}

/** A value main may write under `standalone.project.<id>`. */
export function isWritableStandaloneValue(key: string, value: unknown): boolean {
  if (standaloneProjectIdOfKey(key) === null) return false
  return value === null || readStandaloneProjectEntry(value) !== null
}

// --- Which projects are standalone (section 25.2) ---------------------------------------------

export interface StandaloneProject {
  id: number
  parent_project_id?: number | null
  is_archived?: boolean
}

/**
 * The projects that are standalone lists: a project's own entry decides, else the entry of its
 * nearest ancestor that has one, else normal (`false`). The walk ends at a parent that is not given
 * and at a loop. The Inbox is never standalone and its entry is not used, also not by its
 * subprojects.
 */
export function standaloneProjectIds(
  projects: Iterable<StandaloneProject>,
  entryOf: (projectId: number) => unknown,
  inboxProjectId: number | null | undefined,
): Set<number> {
  const byId = new Map<number, StandaloneProject>()
  for (const project of projects) byId.set(project.id, project)
  const standalone = new Set<number>()
  for (const project of byId.values()) {
    let current: StandaloneProject | undefined = project
    const seen = new Set<number>()
    while (current && !seen.has(current.id)) {
      seen.add(current.id)
      if (current.id !== inboxProjectId) {
        const entry = readStandaloneProjectEntry(entryOf(current.id))
        if (entry !== null) {
          if (entry) standalone.add(project.id)
          break
        }
      }
      const parent: number | null | undefined = current.parent_project_id
      current = parent && parent > 0 ? byId.get(parent) : undefined
    }
  }
  if (typeof inboxProjectId === 'number') standalone.delete(inboxProjectId)
  return standalone
}

/**
 * The entry to write when the person toggles "Standalone list" (section 25.2): `null` when the
 * project would already be what they want without an entry, else `want`.
 */
export function standaloneEntryToWrite(want: boolean, parentIsStandalone: boolean): boolean | null {
  return want === parentIsStandalone ? null : want
}

// --- Section rollup (section 25.4) ------------------------------------------------------------

/**
 * `projectId` together with every active (non-archived) descendant reachable by following
 * `parent_project_id` down from `projectId`, cycle-safe, sorted ascending.
 */
export function activeProjectTreeIds(
  projectId: number,
  projects: Iterable<StandaloneProject>,
): number[] {
  const childrenByParent = new Map<number, StandaloneProject[]>()
  for (const project of projects) {
    if (project.is_archived) continue
    const parent = project.parent_project_id ?? 0
    if (parent > 0) {
      const list = childrenByParent.get(parent)
      if (list) list.push(project)
      else childrenByParent.set(parent, [project])
    }
  }
  const seen = new Set<number>([projectId])
  const queue = [projectId]
  while (queue.length > 0) {
    const current = queue.shift()!
    for (const child of childrenByParent.get(current) ?? []) {
      if (!seen.has(child.id)) {
        seen.add(child.id)
        queue.push(child.id)
      }
    }
  }
  return Array.from(seen).sort((a, b) => a - b)
}

// --- Server clauses (section 25.3) ------------------------------------------------------------

/** Server clause excluding `standaloneIds`, or null when empty. */
export function excludeStandaloneClause(standaloneIds: ReadonlySet<number>): string | null {
  if (standaloneIds.size === 0) return null
  const ids = Array.from(standaloneIds).sort((a, b) => a - b)
  return `project not in ${ids.join(', ')}`
}

/**
 * Combines an optional Work and Personal server clause with the standalone exclusion clause for a
 * paged Logbook listing (section 25.3).
 */
export function combineLogbookClauses(
  workClause: string | null,
  standaloneIds: ReadonlySet<number>,
): string | null {
  const standaloneClause = excludeStandaloneClause(standaloneIds)
  if (!workClause) return standaloneClause
  if (!standaloneClause) return workClause
  return `(${workClause}) && ${standaloneClause}`
}

// --- Custom list opt-in rule (section 25.3) ---------------------------------------------------

const STANDALONE_RULE_FIELDS: ReadonlySet<string> = new Set(['labels', 'project', 'project_id'])

export interface StandaloneCustomListFilter {
  project_ids?: number[] | null
  project_filter_mode?: string
  include_subprojects?: boolean
  label_ids?: number[] | null
  rule?: string | null
}

/**
 * Whether `projectId` is in `targetIds`, or (when `includeSubprojects` is true) has an active
 * (non-archived) ancestor in `targetIds` reachable by walking `parent_project_id` through active
 * projects (cycle-safe, section 3.2).
 */
export function matchesProjectSelection(
  projectId: number,
  targetIds: readonly number[],
  includeSubprojects: boolean,
  projects?: ReadonlyArray<StandaloneProject>,
): boolean {
  if (targetIds.includes(projectId)) return true
  if (!includeSubprojects || !projects || projects.length === 0) return false
  const active = new Map<number, StandaloneProject>()
  for (const project of projects) {
    if (!project.is_archived) active.set(project.id, project)
  }
  if (!active.has(projectId)) return false
  const seen = new Set<number>([projectId])
  let current = active.get(projectId)!.parent_project_id ?? 0
  while (current > 0 && active.has(current) && !seen.has(current)) {
    if (targetIds.includes(current)) return true
    seen.add(current)
    current = active.get(current)!.parent_project_id ?? 0
  }
  return false
}

/**
 * Whether a task in `projectId` is allowed through the standalone-list rule for `filter`
 * (section 25.3). Normal projects always pass; a standalone project passes only when the list
 * explicitly includes it by project (or active ancestor when `include_subprojects` is true),
 * filters by a label, or carries a valid rule with a positive term (`=` or `in`) on `labels`,
 * `project`, or `project_id`.
 */
export function customListAllowsStandalone(
  projectId: number,
  filter: StandaloneCustomListFilter,
  standaloneIds: ReadonlySet<number> | undefined,
  projects?: ReadonlyArray<StandaloneProject>,
): boolean {
  if (!standaloneIds || standaloneIds.size === 0 || !standaloneIds.has(projectId)) return true
  const projectIds = filter.project_ids ?? []
  if (
    projectIds.length > 0
    && filter.project_filter_mode !== 'exclude'
    && matchesProjectSelection(projectId, projectIds, filter.include_subprojects === true, projects)
  ) {
    return true
  }
  const labelIds = filter.label_ids ?? []
  if (labelIds.length > 0) return true
  if (ruleHasPositiveField(filter.rule, STANDALONE_RULE_FIELDS)) return true
  return false
}

// --- List filtering (section 25.3) ------------------------------------------------------------

/**
 * Removes tasks belonging to standalone projects from a list. When `parentOf` is supplied (for
 * lists that nest subtasks under their parent), a subtask whose parent is kept stays shown with it.
 */
export function filterOutStandalone<T extends { id: number; project_id?: number | null }>(
  tasks: readonly T[],
  standaloneIds: ReadonlySet<number>,
  parentOf?: (task: T) => number | null | undefined,
): T[] {
  if (standaloneIds.size === 0) return tasks as T[]
  if (!parentOf) {
    return tasks.filter((task) => typeof task.project_id !== 'number' || !standaloneIds.has(task.project_id))
  }
  const byId = new Map<number, T>()
  for (const task of tasks) byId.set(task.id, task)
  const kept = new Map<number, boolean>()
  const isKept = (task: T, stack: Set<number>): boolean => {
    const cached = kept.get(task.id)
    if (cached !== undefined) return cached
    if (stack.has(task.id)) return false
    stack.add(task.id)
    const own = typeof task.project_id !== 'number' || !standaloneIds.has(task.project_id)
    if (own) {
      kept.set(task.id, true)
      return true
    }
    const parentId = parentOf(task)
    const parent = parentId != null ? byId.get(parentId) : undefined
    const result = parent ? isKept(parent, stack) : false
    kept.set(task.id, result)
    return result
  }
  return tasks.filter((task) => isKept(task, new Set()))
}
