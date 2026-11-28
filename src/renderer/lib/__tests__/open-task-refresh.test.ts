import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createOpenTaskRefresh, OPEN_TASK_REFRESH_MS } from '../open-task-refresh'

function setup(options: { visible?: boolean; skip?: boolean; read?: () => Promise<unknown> | void } = {}) {
  const state = { visible: options.visible ?? true, skip: options.skip ?? false }
  const read = vi.fn(options.read ?? (() => undefined))
  const refresh = createOpenTaskRefresh({
    setTimer: (run, ms) => setTimeout(run, ms),
    clearTimer: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
    isVisible: () => state.visible,
    shouldSkip: () => state.skip,
    read,
  })
  return { state, read, refresh }
}

describe('open task refresh (cross-app semantics 19.5)', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  it('reads every 15 seconds once the card is open (opening is read by the card itself)', async () => {
    const { read, refresh } = setup()
    refresh.start()
    expect(read).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(OPEN_TASK_REFRESH_MS - 1)
    expect(read).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(read).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(OPEN_TASK_REFRESH_MS * 2)
    expect(read).toHaveBeenCalledTimes(3)
    refresh.stop()
  })

  it('stops when the card closes', async () => {
    const { read, refresh } = setup()
    refresh.start()
    await vi.advanceTimersByTimeAsync(OPEN_TASK_REFRESH_MS)
    refresh.stop()
    await vi.advanceTimersByTimeAsync(OPEN_TASK_REFRESH_MS * 3)
    expect(read).toHaveBeenCalledTimes(1)
  })

  it('reads nothing while the window is hidden; coming back reads at once and then every 15 seconds', async () => {
    const { state, read, refresh } = setup()
    refresh.start()
    state.visible = false
    refresh.visibilityChanged()
    await vi.advanceTimersByTimeAsync(OPEN_TASK_REFRESH_MS * 4)
    expect(read).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(5_000)
    state.visible = true
    refresh.visibilityChanged()
    expect(read).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(OPEN_TASK_REFRESH_MS)
    expect(read).toHaveBeenCalledTimes(2)
    refresh.stop()
  })

  it('opened in a hidden window it waits until the window is shown', async () => {
    const { state, read, refresh } = setup({ visible: false })
    refresh.start()
    await vi.advanceTimersByTimeAsync(OPEN_TASK_REFRESH_MS * 2)
    expect(read).not.toHaveBeenCalled()
    state.visible = true
    refresh.visibilityChanged()
    expect(read).toHaveBeenCalledTimes(1)
    refresh.stop()
  })

  it('skips a tick while something must not be replaced, and reads at the next one', async () => {
    const { state, read, refresh } = setup({ skip: true })
    refresh.start()
    await vi.advanceTimersByTimeAsync(OPEN_TASK_REFRESH_MS)
    expect(read).not.toHaveBeenCalled()
    state.skip = false
    await vi.advanceTimersByTimeAsync(OPEN_TASK_REFRESH_MS)
    expect(read).toHaveBeenCalledTimes(1)
    refresh.stop()
  })

  it('never starts a second read while one is running', async () => {
    let finish: () => void = () => {}
    const { read, refresh } = setup({ read: () => new Promise<void>((resolve) => { finish = resolve }) })
    refresh.start()
    await vi.advanceTimersByTimeAsync(OPEN_TASK_REFRESH_MS * 2)
    expect(read).toHaveBeenCalledTimes(1)
    finish()
    await vi.advanceTimersByTimeAsync(OPEN_TASK_REFRESH_MS)
    expect(read).toHaveBeenCalledTimes(2)
    refresh.stop()
  })

  it('a read that throws does not stop the timer', async () => {
    const { read, refresh } = setup({ read: () => { throw new Error('offline') } })
    refresh.start()
    await vi.advanceTimersByTimeAsync(OPEN_TASK_REFRESH_MS * 2)
    expect(read).toHaveBeenCalledTimes(2)
    refresh.stop()
  })
})
