import { create } from 'zustand'
import type { Task } from '@/lib/vikunja-types'
import { useSelectionStore } from './selection-store'

/**
 * A task shown in a card of its own, over the page (`OpenTaskCardHost`): the place a link to a task
 * ends when no list took it (lib/open-task.ts), so opening a task never does nothing.
 */
interface TaskCardState {
  card: { id: number; task: Task | null } | null
  show: (id: number, task?: Task | null) => void
  close: () => void
}

export const useTaskCardStore = create<TaskCardState>((set) => ({
  card: null,
  show: (id, task = null) => {
    // The row mounts with its card open: no list row to morph from.
    useSelectionStore.setState({ expandedTaskId: id, focusedTaskId: id, openedSubtasks: [] })
    set({ card: { id, task: task && task.id === id ? task : null } })
  },
  close: () => set({ card: null }),
}))
