import { create } from 'zustand'
import { runTaskTransition, transitionIds } from '@/lib/task-transition'
import type { OpenRequest } from '@/lib/open-task'
import type { Task } from '@/lib/vikunja-types'

const NO_IDS: ReadonlySet<number> = new Set()

/** A subtask opened from its parent's card: its row is shown under the parent's row. */
export interface OpenedSubtask {
  parentId: number
  id: number
}

interface SelectionState {
  expandedTaskId: number | null
  focusedTaskId: number | null
  /**
   * A task asked to be shown (Quick find, a clicked reminder, Quick View's "open in app"; see
   * `lib/open-task.ts`). The app goes to the task's list; the row for that task, or for one of its
   * parents, opens it when it appears.
   */
  openRequest: OpenRequest | null
  /** Live router pathname synced by OpenRequestWatcher, so a departing route never consumes a request meant for another route. */
  currentPathname: string | null
  setCurrentPathname: (pathname: string | null) => void
  /**
   * The tasks a link asked for (the task and its parents): the list it went to keeps them through
   * its filters until the view is left (`withRevealed`).
   */
  revealedTaskIds: ReadonlySet<number>
  /** The card a request opened: it scrolls itself into view once, then this is cleared. */
  scrollToTaskId: number | null
  /** Multi-selection of task ids — separate from the single focused/expanded task. */
  selectedTaskIds: Set<number>
  /** Anchor row for shift-click range selection. */
  selectionAnchorId: number | null
  /**
   * The subtasks opened from a card ("Open" on a subtask), outermost first. Lists leave subtasks out,
   * so a parent row shows the ones listed here as rows of their own under it until another task opens.
   */
  openedSubtasks: OpenedSubtask[]
  /** A task made from a template: its title is selected when its card opens, once. */
  selectTitleTaskId: number | null
  selectTitleOf: (id: number | null) => void
  setExpandedTask: (id: number | null) => void
  toggleExpandedTask: (id: number) => void
  /** Open a subtask of the task whose card shows it: the card closes and the subtask opens under it. */
  openSubtask: (parentId: number, id: number) => void
  setFocusedTask: (id: number | null) => void
  requestOpenTask: (id: number, details?: { ancestors?: readonly number[]; task?: Task | null; targetPathname?: string | null }) => void
  /**
   * A row calls this once it is on screen when the request names it: the requested task's own row
   * expands; a parent's row opens the subtasks down to the requested one under it. Either way the
   * requested task expands, takes focus and is scrolled into view.
   */
  openRequestedTask: (rowId: number) => void
  /** Give up on a request that was never taken (the task is not in the list that opened). */
  clearOpenRequest: (id: number) => void
  /** The view a link went to was left: its lists filter as usual again. */
  clearRevealed: () => void
  clearScrollTo: (id: number) => void
  collapseAll: () => void
  toggleSelected: (id: number) => void
  selectOnly: (id: number) => void
  setSelectedRange: (ids: number[]) => void
  clearSelection: () => void
  setSelectionAnchor: (id: number | null) => void
  /** A task created offline got its real id: keep it expanded / focused / selected. */
  remapTaskIds: (idMap: ReadonlyMap<number, number>) => void
}

type Get = () => SelectionState
type SetState = (partial: Partial<SelectionState>) => void

/** The task a running open/close transition is about to expand (its state change is applied a moment later). */
let requested: { id: number | null } | null = null

/** The expanded task as the user last asked for it, before a running transition has applied it. */
function expandedNow(get: Get): number | null {
  return requested ? requested.id : get().expandedTaskId
}

/**
 * The expanded task as the user last asked for it. Key handlers read this instead of
 * `getState().expandedTaskId`, which still shows the old task while an open/close transition has not
 * applied its change yet (two handlers for one key press would otherwise disagree).
 */
export const currentExpandedTaskId = (): number | null => expandedNow(useSelectionStore.getState)

function expand(get: Get, set: SetState, next: number | null): void {
  const current = expandedNow(get)
  if (current === next) return
  // Opening any other task puts the opened subtasks away; closing one keeps its row where it is.
  const { openedSubtasks } = get()
  if (next !== null && openedSubtasks.length > 0 && !openedSubtasks.some((entry) => entry.id === next)) {
    set({ openedSubtasks: [] })
  }
  const request = { id: next }
  requested = request
  runTaskTransition(transitionIds(current, next), () => {
    set({ expandedTaskId: next })
    if (requested === request) requested = null
  })
}

export const useSelectionStore = create<SelectionState>((set, get) => ({
  expandedTaskId: null,
  focusedTaskId: null,
  openRequest: null,
  currentPathname: null,
  setCurrentPathname: (pathname) => set((state) => (state.currentPathname === pathname ? state : { currentPathname: pathname })),
  revealedTaskIds: NO_IDS,
  scrollToTaskId: null,
  selectedTaskIds: new Set(),
  selectionAnchorId: null,
  openedSubtasks: [],

  // Opening, closing and switching the expanded task go through the open/close transition (lib/task-transition.ts).
  selectTitleTaskId: null,

  selectTitleOf: (id) => set({ selectTitleTaskId: id }),

  setExpandedTask: (id) => expand(get, set, id),

  toggleExpandedTask: (id) => expand(get, set, expandedNow(get) === id ? null : id),

  openSubtask: (parentId, id) => {
    // A subtask of an opened subtask goes one level deeper; any other parent starts a new trail.
    const trail = get().openedSubtasks
    const at = trail.findIndex((entry) => entry.id === parentId)
    set({ openedSubtasks: [...trail.slice(0, at + 1), { parentId, id }], focusedTaskId: id })
    expand(get, set, id)
  },

  setFocusedTask: (id) => set({ focusedTaskId: id }),

  requestOpenTask: (id, details = {}) => {
    const ancestors = details.ancestors ?? []
    set({
      openRequest: { id, ancestors, task: details.task ?? null, targetPathname: details.targetPathname ?? null },
      revealedTaskIds: new Set([id, ...ancestors]),
    })
  },

  openRequestedTask: (rowId) =>
    set((state) => {
      const request = state.openRequest
      if (!request) return state
      const id = request.id
      if (rowId === id) {
        // Opening any other task puts the opened subtasks away (as `expand` does).
        const openedSubtasks = state.openedSubtasks.some((entry) => entry.id === id) ? state.openedSubtasks : []
        return { expandedTaskId: id, focusedTaskId: id, openRequest: null, scrollToTaskId: id, openedSubtasks }
      }
      const at = request.ancestors.indexOf(rowId)
      if (at < 0) return state
      // The parent's row shows each subtask on the way down as a row of its own under it.
      const path = [...request.ancestors.slice(at), id]
      const openedSubtasks = path.slice(1).map((child, index) => ({ parentId: path[index], id: child }))
      return { expandedTaskId: id, focusedTaskId: id, openRequest: null, scrollToTaskId: id, openedSubtasks }
    }),

  clearOpenRequest: (id) => set((state) => (state.openRequest?.id === id ? { openRequest: null } : state)),

  clearRevealed: () => set((state) => (state.revealedTaskIds.size === 0 ? state : { revealedTaskIds: NO_IDS })),

  clearScrollTo: (id) => set((state) => (state.scrollToTaskId === id ? { scrollToTaskId: null } : state)),

  collapseAll: () => expand(get, set, null),

  // Always assign a NEW Set so React re-renders subscribers.
  toggleSelected: (id) =>
    set((state) => {
      const next = new Set(state.selectedTaskIds)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return { selectedTaskIds: next, selectionAnchorId: id }
    }),

  selectOnly: (id) => set({ selectedTaskIds: new Set([id]), selectionAnchorId: id }),

  setSelectedRange: (ids) => set({ selectedTaskIds: new Set(ids) }),

  clearSelection: () => set({ selectedTaskIds: new Set(), selectionAnchorId: null }),

  setSelectionAnchor: (id) => set({ selectionAnchorId: id }),

  remapTaskIds: (idMap) =>
    set((state) => {
      const map = (id: number | null) => (id === null ? null : (idMap.get(id) ?? id))
      const touched =
        [state.expandedTaskId, state.focusedTaskId, state.selectionAnchorId].some((id) => id !== null && idMap.has(id)) ||
        [...state.selectedTaskIds].some((id) => idMap.has(id))
      if (!touched) return state
      return {
        expandedTaskId: map(state.expandedTaskId),
        focusedTaskId: map(state.focusedTaskId),
        selectionAnchorId: map(state.selectionAnchorId),
        selectedTaskIds: new Set([...state.selectedTaskIds].map((id) => idMap.get(id) ?? id)),
      }
    }),
}))
