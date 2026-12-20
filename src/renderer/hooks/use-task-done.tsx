import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { useQueryClient, type QueryClient } from '@tanstack/react-query'
import { openBlockers, type BlockableTask, type DoneOf } from '../../shared/blocked-tasks'
import { cachedTasks } from './use-subtask-attach'

// Whether the window's copy of a task is done (cross-app semantics 3.10): the Blocked mark and the
// list conditions read it, so a blocker completed here stops counting at once, before the blocked
// task's own relation entry says so.

interface TaskDoneState {
  /** True done, false open, undefined: the window holds no copy. */
  doneOf: DoneOf
  /** The title of a task the window holds, for the mark's hover list. */
  titleOf: (taskId: number) => string | null
}

interface Snapshot extends TaskDoneState {
  done: Map<number, boolean>
  titles: Map<number, string>
}

const NONE: TaskDoneState = { doneOf: () => undefined, titleOf: () => null }
const TaskDoneContext = createContext<TaskDoneState>(NONE)

function snapshotOf(qc: QueryClient): Snapshot {
  const done = new Map<number, boolean>()
  const titles = new Map<number, string>()
  for (const task of cachedTasks(qc)) {
    done.set(task.id, task.done === true)
    titles.set(task.id, task.title)
  }
  return { done, titles, doneOf: (id) => done.get(id), titleOf: (id) => titles.get(id) ?? null }
}

/** Whether two snapshots say the same: then the old one is kept, so nothing that reads it runs again. */
function same(a: Snapshot, b: Snapshot): boolean {
  if (a.done.size !== b.done.size || a.titles.size !== b.titles.size) return false
  for (const [id, done] of a.done) if (b.done.get(id) !== done) return false
  for (const [id, title] of a.titles) if (b.titles.get(id) !== title) return false
  return true
}

/** Follows the task lists the window holds; read with `useTaskDone`. */
export function TaskDoneProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient()
  const [state, setState] = useState<Snapshot>(() => snapshotOf(qc))
  useEffect(() => {
    let frame = 0
    const unsubscribe = qc.getQueryCache().subscribe((event) => {
      if (event.type !== 'updated' && event.type !== 'removed') return
      const key = event.query.queryKey[0]
      if (key !== 'tasks' && key !== 'view-tasks' && key !== 'section-tasks') return
      // Many lists change in one go (an optimistic update writes them all): read them once.
      if (frame) return
      frame = requestAnimationFrame(() => {
        frame = 0
        const next = snapshotOf(qc)
        setState((previous) => (same(previous, next) ? previous : next))
      })
    })
    return () => {
      unsubscribe()
      if (frame) cancelAnimationFrame(frame)
    }
  }, [qc])
  return <TaskDoneContext.Provider value={state}>{children}</TaskDoneContext.Provider>
}

export function useTaskDone(): TaskDoneState {
  return useContext(TaskDoneContext)
}

export interface OpenBlocker {
  id: number
  /** The window's own title first, then the relation's; null when neither is known. */
  title: string | null
}

/** The open tasks `task` waits on (3.10), for its Blocked mark; none while `shown` is false. */
export function useOpenBlockers(task: BlockableTask, shown = true): OpenBlocker[] {
  const { doneOf, titleOf } = useTaskDone()
  return useMemo(() => {
    if (!shown) return []
    return openBlockers(task, doneOf).map((entry) => ({
      id: entry.id,
      title: titleOf(entry.id) ?? (typeof entry.title === 'string' ? entry.title : null),
    }))
  }, [shown, task.done, task.related_tasks, doneOf, titleOf])
}
