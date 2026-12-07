// The numbers behind the sidebar progress rings: how many tasks of a project are done out of all
// its tasks. The done count comes from the main process (one cheap request per project, carriers
// excluded); the open count is read off the open tasks the sidebar already holds.

export interface ProjectProgress {
  done: number
  total: number
  /** 0 to 1; the share of the project's tasks that are done. */
  fraction: number
}

export interface ProjectCountNode {
  id: number
  children: ReadonlyArray<ProjectCountNode>
}

/** Open (not done) tasks per project id. Tasks that are done are ignored. */
export function openCountsByProject(tasks: ReadonlyArray<{ project_id: number; done: boolean }>): Map<number, number> {
  const counts = new Map<number, number>()
  for (const task of tasks) {
    if (task.done) continue
    counts.set(task.project_id, (counts.get(task.project_id) ?? 0) + 1)
  }
  return counts
}

/**
 * Open task counts rolled up through the project tree: each project's count is its own open tasks
 * plus every descendant's in `roots`. Only active, listed projects are in `roots`, so archived
 * subprojects (and subprojects hidden by Focus or Work mode) are never counted.
 */
export function subtreeOpenCounts(
  roots: ReadonlyArray<ProjectCountNode>,
  openCounts: ReadonlyMap<number, number>,
): Map<number, number> {
  const totals = new Map<number, number>()
  const visit = (node: ProjectCountNode, visiting: Set<number>): number => {
    const cached = totals.get(node.id)
    if (cached !== undefined) return cached
    if (visiting.has(node.id)) return 0
    visiting.add(node.id)
    let sum = openCounts.get(node.id) ?? 0
    for (const child of node.children) sum += visit(child, visiting)
    visiting.delete(node.id)
    totals.set(node.id, sum)
    return sum
  }
  for (const root of roots) visit(root, new Set())
  return totals
}

/** Null when the project has no tasks (a ring would say nothing) or a count is not known yet. */
export function projectProgress(done: number | undefined, open: number | undefined): ProjectProgress | null {
  if (done === undefined || open === undefined) return null
  if (!Number.isFinite(done) || !Number.isFinite(open) || done < 0 || open < 0) return null
  const total = done + open
  if (total === 0) return null
  return { done, total, fraction: done / total }
}

/** What assistive technology reads for a ring: "3 of 8 done". */
export function progressLabel(progress: ProjectProgress): string {
  return `${progress.done} of ${progress.total} done`
}

/**
 * The open-task count a sidebar row shows: null while the counts load and for a project without
 * open tasks (the row then shows nothing, as on mobile). Hidden tasks are never in `openCounts`.
 */
export function shownOpenCount(openCounts: ReadonlyMap<number, number> | null, projectId: number): number | null {
  const count = openCounts?.get(projectId) ?? 0
  return count > 0 ? count : null
}

/** What assistive technology reads for a count: "1 open task", "3 open tasks". */
export function openTaskCountLabel(count: number): string {
  return `${count} open ${count === 1 ? 'task' : 'tasks'}`
}
