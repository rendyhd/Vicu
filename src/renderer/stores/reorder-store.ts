import { create } from 'zustand'
import type { Task } from '@/lib/vikunja-types'
import { DEFAULT_TASK_ORDER, type TaskOrderKey } from '../../shared/task-order'
import type { GatheredOrder } from '../../shared/gathered-order'

export interface SectionContext {
  viewId: number
  tasks: Task[]
  /** The section project's task order: which rows may be dragged and which anchor a drop. */
  order: TaskOrderKey
}

/**
 * Rows on screen that come from projects (Today, Upcoming ...; cross-app semantics 12.7), as one
 * group shows them. A drag there is a new place in the task's project.
 */
export interface GatheredList {
  tasks: readonly Task[]
  order: GatheredOrder
}

interface ReorderState {
  viewId: number | null
  orderedTasks: Task[]
  /** The task order of the list in `orderedTasks` (cross-app semantics 12.4). */
  order: TaskOrderKey
  sectionContexts: Map<number, SectionContext>
  setReorderContext: (viewId: number | null, tasks: Task[], order?: TaskOrderKey) => void
  setSectionReorderContext: (projectId: number, viewId: number, tasks: Task[], order?: TaskOrderKey) => void
  clearSectionContexts: () => void
  /** By the component that shows them; null when it goes. */
  gatheredLists: ReadonlyMap<string, GatheredList>
  setGatheredList: (key: string, list: GatheredList | null) => void
}

export const useReorderStore = create<ReorderState>((set) => ({
  viewId: null,
  orderedTasks: [],
  order: DEFAULT_TASK_ORDER,
  sectionContexts: new Map(),
  setReorderContext: (viewId, orderedTasks, order = DEFAULT_TASK_ORDER) => set({ viewId, orderedTasks, order }),
  setSectionReorderContext: (projectId, viewId, tasks, order = DEFAULT_TASK_ORDER) =>
    set((state) => {
      const next = new Map(state.sectionContexts)
      next.set(projectId, { viewId, tasks, order })
      return { sectionContexts: next }
    }),
  clearSectionContexts: () => set({ sectionContexts: new Map() }),
  gatheredLists: new Map(),
  setGatheredList: (key, list) =>
    set((state) => {
      const next = new Map(state.gatheredLists)
      if (list) next.set(key, list)
      else next.delete(key)
      return { gatheredLists: next }
    }),
}))

/**
 * The rows gathered from projects that hold the task. Asked before `reorderContextOf`, whose view
 * list stays from the last project that was open.
 */
export function gatheredListOf(state: Pick<ReorderState, 'gatheredLists'>, taskId: number): GatheredList | null {
  for (const list of state.gatheredLists.values()) {
    if (list.tasks.some((task) => task.id === taskId)) return list
  }
  return null
}

/**
 * The list a task is reordered in: the view's own list when it holds the task, else the section
 * that does. Null when no list on screen holds it (or the list has no view id yet).
 */
export function reorderContextOf(
  state: Pick<ReorderState, 'viewId' | 'orderedTasks' | 'order' | 'sectionContexts'>,
  taskId: number,
): SectionContext | null {
  if (state.viewId && state.orderedTasks.some((t) => t.id === taskId)) {
    return { viewId: state.viewId, tasks: state.orderedTasks, order: state.order }
  }
  for (const ctx of state.sectionContexts.values()) {
    if (ctx.tasks.some((t) => t.id === taskId)) return ctx
  }
  return null
}
