import type { QueryClient } from '@tanstack/react-query'
import type { Task } from '@/lib/vikunja-types'
import type { SectionTaskCacheEntry } from '@/lib/section-task-cache'
import { taskDescendants } from '@/lib/task-hierarchy'

/**
 * Visible task rows in document (visual) order. The only elements carrying
 * `data-task-id` are TaskRow's collapsed row and expanded card, so this returns
 * exactly the visible tasks across the parent list and every section — the
 * source of truth for shift-range, select-all, and copy ordering. (The outer
 * TaskList's `tasks` prop omits section tasks, so we can't use that.)
 */
export function orderedTaskIds(): number[] {
  const ids: number[] = []
  const seen = new Set<number>()
  document.querySelectorAll('[data-task-id]').forEach((el) => {
    const id = Number(el.getAttribute('data-task-id'))
    if (!Number.isNaN(id) && !seen.has(id)) {
      seen.add(id)
      ids.push(id)
    }
  })
  return ids
}

export function isTaskNestedInCurrentList(task: Task): boolean {
  return (task.related_tasks?.parenttask ?? []).some((parent) =>
    document.querySelector(`[data-task-id="${parent.id}"]`) !== null,
  )
}

/**
 * Resolve selected ids to full Task objects by scanning the same three TanStack
 * cache families the mutations read: ['tasks'] (smart lists/search),
 * ['view-tasks'] (inbox/project list), and ['section-tasks'] (sub-project
 * sections). Deduped by id; returns the tasks that resolve.
 */
export function resolveSelectedTasks(qc: QueryClient, ids: Set<number>): Task[] {
  if (ids.size === 0) return []
  const map = new Map<number, Task>()

  const flat = [
    ...qc.getQueriesData<Task[]>({ queryKey: ['tasks'] }),
    ...qc.getQueriesData<Task[]>({ queryKey: ['view-tasks'] }),
  ]
  for (const [, data] of flat) {
    if (!data) continue
    for (const t of data) {
      for (const candidate of [t, ...taskDescendants(t)]) {
        if (ids.has(candidate.id) && !map.has(candidate.id)) map.set(candidate.id, candidate)
      }
    }
  }

  for (const [, sections] of qc.getQueriesData<SectionTaskCacheEntry[]>({
    queryKey: ['section-tasks'],
  })) {
    if (!sections) continue
    for (const s of sections) {
      for (const t of s.tasks) {
        for (const candidate of [t, ...taskDescendants(t)]) {
          if (ids.has(candidate.id) && !map.has(candidate.id)) map.set(candidate.id, candidate)
        }
      }
    }
  }

  const result: Task[] = []
  for (const id of ids) {
    const t = map.get(id)
    if (t) result.push(t)
  }
  return result
}

/**
 * Resolve `ids` to tasks in visual DOM order, falling back to `fallbackTasks` if any id is not
 * present in the query caches.
 */
export function orderedSelectedTasks(
  qc: QueryClient,
  ids: Set<number>,
  fallbackTasks: readonly Task[] = [],
): Task[] {
  if (ids.size === 0) return []
  const byId = new Map<number, Task>()
  for (const t of fallbackTasks) {
    if (ids.has(t.id) && !byId.has(t.id)) byId.set(t.id, t)
  }
  for (const t of resolveSelectedTasks(qc, ids)) {
    byId.set(t.id, t)
  }
  const ordered: Task[] = []
  const used = new Set<number>()
  // DOM order first (what the user sees)…
  for (const id of orderedTaskIds()) {
    if (!ids.has(id)) continue
    const t = byId.get(id)
    if (t) {
      ordered.push(t)
      used.add(id)
    }
  }
  // …then any selected tasks not currently in the DOM (defensive).
  for (const [id, t] of byId) {
    if (!used.has(id)) ordered.push(t)
  }
  return ordered
}

/**
 * Copy the selected tasks' titles to the clipboard, one per line, in visual
 * order. Uses CRLF on Windows so the text pastes with real line breaks into any
 * editor (including older Notepad).
 */
export async function copySelectedTitles(qc: QueryClient, ids: Set<number>): Promise<void> {
  const titles = orderedSelectedTasks(qc, ids).map((t) => t.title)
  if (titles.length === 0) return
  const sep = window.api.platform === 'win32' ? '\r\n' : '\n'
  await navigator.clipboard.writeText(titles.join(sep))
}
