/**
 * Blocked tasks (docs/cross-app-semantics-v1.md section 3.10): a task is blocked by the tasks of
 * its `blocked` relation that are still open. Android has the same rules (`util/BlockedTasks.kt`);
 * both run the `blockedTasks` vectors of test-fixtures/cross-app-semantics-v1.json.
 *
 * `doneOf` is what the device's own copies say: true done, false open, undefined no copy; without a
 * copy the relation's own `done` decides. Pure, with or without Pro.
 *
 * This file imports nothing, so every tsconfig can include it.
 */

export interface BlockerEntry {
  id: number
  done?: boolean
  /** The server sends whole tasks; the mark's hover list reads the title when the window holds no copy. */
  title?: string
}

export interface BlockableTask {
  id: number
  done?: boolean
  related_tasks?: {
    blocked?: ReadonlyArray<BlockerEntry> | null
    [kind: string]: unknown
  } | null
}

export type DoneOf = (taskId: number) => boolean | undefined

/** The values of the custom-list condition `blocked` this version knows (section 3.2). */
export const BLOCKED_VALUES = ['hide', 'only'] as const
export type BlockedCondition = (typeof BLOCKED_VALUES)[number]

/** Absent, `show` or a value this version does not know: no condition. */
export function readBlockedCondition(value: unknown): BlockedCondition | null {
  return value === 'hide' || value === 'only' ? value : null
}

/** Whether a blocker entry is still open: the device's copy first, then the relation's `done`. */
export function isOpenBlocker(entry: BlockerEntry, doneOf: DoneOf): boolean {
  const done = doneOf(entry.id)
  return done === undefined ? entry.done !== true : !done
}

function blockedEntries(task: BlockableTask): ReadonlyArray<BlockerEntry> {
  const entries = task.related_tasks?.blocked
  return Array.isArray(entries) ? entries : []
}

/** The open tasks `task` waits on; none for a done task. */
export function openBlockers(task: BlockableTask, doneOf: DoneOf): BlockerEntry[] {
  if (task.done) return []
  return blockedEntries(task).filter((entry) => isOpenBlocker(entry, doneOf))
}

/** How many open tasks `task` waits on: the count on its Blocked mark, 0 when it is not blocked. */
export function blockedCount(task: BlockableTask, doneOf: DoneOf): number {
  return openBlockers(task, doneOf).length
}

export function isBlocked(task: BlockableTask, doneOf: DoneOf): boolean {
  return blockedCount(task, doneOf) > 0
}

/** Whether `task` passes the `blocked` condition (section 3.2). */
export function matchesBlocked(task: BlockableTask, value: unknown, doneOf: DoneOf): boolean {
  const condition = readBlockedCondition(value)
  if (condition === null) return true
  return condition === 'hide' ? !isBlocked(task, doneOf) : isBlocked(task, doneOf)
}

/** A done lookup from the device's copies: `tasks` (which may include done ones), else undefined. */
export function doneLookup(tasks: Iterable<{ id: number; done?: boolean }>): DoneOf {
  const done = new Map<number, boolean>()
  for (const task of tasks) done.set(task.id, task.done === true)
  return (id) => done.get(id)
}

export interface BlockersFirst<T> {
  tasks: T[]
  /** The rows placed before their own turn: they cannot be dragged (section 3.6). */
  moved: Set<number>
}

/**
 * Blockers first (section 3.6): `rows` in the list's sorted order, with each open blocker that is a
 * row moved to just above the first row it blocks, its own blockers above it. Relations that form a
 * loop among the rows are left out, so a loop keeps the list's order.
 */
export function blockersFirst<T extends BlockableTask>(rows: readonly T[], doneOf: DoneOf): BlockersFirst<T> {
  if (rows.length < 2) return { tasks: [...rows], moved: new Set() }
  const byId = new Map<number, T>()
  const place = new Map<number, number>()
  rows.forEach((row, index) => {
    if (!byId.has(row.id)) byId.set(row.id, row)
    if (!place.has(row.id)) place.set(row.id, index)
  })

  const edges = new Map<number, number[]>()
  let any = false
  for (const row of byId.values()) {
    const targets = [...new Set(openBlockers(row, doneOf).map((entry) => entry.id).filter((id) => byId.has(id)))]
    if (targets.length) any = true
    edges.set(row.id, targets)
  }
  if (!any) return { tasks: [...rows], moved: new Set() }
  const loops = loopEdges(edges)
  const blockersOf = new Map<number, number[]>()
  for (const [from, targets] of edges) {
    blockersOf.set(from, targets.filter((to) => !loops.has(`${from}>${to}`)).sort((a, b) => place.get(a)! - place.get(b)!))
  }

  const placed = new Set<number>()
  const moved = new Set<number>()
  // Iterative depth first, so a long chain cannot overflow the stack.
  const placeRow = (root: number): void => {
    if (placed.has(root)) return
    const visiting = new Set<number>([root])
    const stack: Array<{ id: number; next: number }> = [{ id: root, next: 0 }]
    while (stack.length) {
      const frame = stack[stack.length - 1]
      const blockers = blockersOf.get(frame.id) ?? []
      let pending = -1
      for (let i = frame.next; i < blockers.length; i++) {
        if (!placed.has(blockers[i]) && !visiting.has(blockers[i])) {
          pending = i
          break
        }
      }
      if (pending !== -1) {
        frame.next = pending + 1
        visiting.add(blockers[pending])
        stack.push({ id: blockers[pending], next: 0 })
        continue
      }
      stack.pop()
      visiting.delete(frame.id)
      placed.add(frame.id)
      if (frame.id !== root) moved.add(frame.id)
    }
  }
  for (const id of byId.keys()) placeRow(id)
  if (!moved.size) return { tasks: [...rows], moved }
  return { tasks: [...placed].map((id) => byId.get(id)!), moved }
}

/**
 * The edges inside a strongly connected component of the graph `edges` (from a task to the tasks it
 * waits on), and self loops, as `from>to`. Targets that are not keys are not followed.
 */
export function loopEdges(edges: ReadonlyMap<number, readonly number[]>): Set<string> {
  // Iterative Tarjan; an edge inside one component is a loop edge.
  let index = 0
  const indices = new Map<number, number>()
  const lowlinks = new Map<number, number>()
  const onStack = new Set<number>()
  const stack: number[] = []
  const component = new Map<number, number>()
  let componentId = 0
  for (const root of edges.keys()) {
    if (indices.has(root)) continue
    const work: Array<{ node: number; next: number }> = [{ node: root, next: 0 }]
    indices.set(root, index)
    lowlinks.set(root, index++)
    stack.push(root)
    onStack.add(root)
    while (work.length) {
      const frame = work[work.length - 1]
      const targets = edges.get(frame.node) ?? []
      if (frame.next < targets.length) {
        const target = targets[frame.next++]
        if (!edges.has(target)) continue
        if (!indices.has(target)) {
          indices.set(target, index)
          lowlinks.set(target, index++)
          stack.push(target)
          onStack.add(target)
          work.push({ node: target, next: 0 })
        } else if (onStack.has(target)) {
          lowlinks.set(frame.node, Math.min(lowlinks.get(frame.node)!, indices.get(target)!))
        }
        continue
      }
      work.pop()
      if (work.length) {
        const parent = work[work.length - 1].node
        lowlinks.set(parent, Math.min(lowlinks.get(parent)!, lowlinks.get(frame.node)!))
      }
      if (lowlinks.get(frame.node) === indices.get(frame.node)) {
        let member: number
        do {
          member = stack.pop()!
          onStack.delete(member)
          component.set(member, componentId)
        } while (member !== frame.node)
        componentId++
      }
    }
  }
  const result = new Set<string>()
  for (const [from, targets] of edges) {
    for (const to of targets) {
      if (edges.has(to) && component.get(from) === component.get(to)) result.add(`${from}>${to}`)
    }
  }
  return result
}
