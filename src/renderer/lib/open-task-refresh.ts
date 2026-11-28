/**
 * Reading an open task card again (docs/cross-app-semantics-v1.md section 19.5): while the card is
 * open and the window is visible, the task and its subtasks' positions are read every 15 seconds;
 * the window coming back reads at once and then every 15 seconds again. A tick is skipped while
 * the person drags a subtask, while a field of the card has unsaved text, and while changes to the
 * task or its subtasks wait to be sent. No timers of its own: the hook passes them in, the tests a
 * fake clock.
 */

export const OPEN_TASK_REFRESH_MS = 15_000

export interface OpenTaskRefreshDeps {
  setTimer(run: () => void, ms: number): unknown
  clearTimer(handle: unknown): void
  /** The window is in front and not hidden. */
  isVisible(): boolean
  /** Something on the card holds what a read must not replace, or changes wait to be sent. */
  shouldSkip(): boolean
  /** One read of the task and its subtasks' positions. */
  read(): Promise<unknown> | void
}

export interface OpenTaskRefresh {
  /** The card opened (its own queries read it now): read every 15 seconds. */
  start(): void
  /** The card closed. */
  stop(): void
  /** The window was hidden or shown again. */
  visibilityChanged(): void
}

export function createOpenTaskRefresh(deps: OpenTaskRefreshDeps): OpenTaskRefresh {
  let running = false
  let timer: unknown = null
  let reading = false

  const clear = () => {
    if (timer !== null) deps.clearTimer(timer)
    timer = null
  }

  const schedule = () => {
    clear()
    if (!running || !deps.isVisible()) return
    timer = deps.setTimer(tick, OPEN_TASK_REFRESH_MS)
  }

  const readNow = () => {
    // One read at a time; a skipped tick waits for the next.
    if (reading || deps.shouldSkip()) return
    reading = true
    let pending: Promise<unknown> | void
    try {
      pending = deps.read()
    } catch {
      pending = undefined
    }
    Promise.resolve(pending).catch(() => {}).finally(() => { reading = false })
  }

  function tick() {
    timer = null
    if (!running) return
    if (!deps.isVisible()) return
    readNow()
    schedule()
  }

  return {
    start() {
      if (running) return
      running = true
      schedule()
    },
    stop() {
      running = false
      clear()
    },
    visibilityChanged() {
      if (!running) return
      if (!deps.isVisible()) {
        clear()
        return
      }
      readNow()
      schedule()
    },
  }
}
