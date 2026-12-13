import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { upsertRoutineEnvelope, type RoutinePayload } from '../../shared/routines'

type CarrierResult = { success: true; data: Array<Record<string, unknown>> } | { success: false; error: string }

const showNotification = vi.fn()
const loadConfig = vi.fn()
const loadRoutineCarriers = vi.fn<() => Promise<CarrierResult>>()
const ensureKnownUserId = vi.fn<() => Promise<number | null>>()

vi.mock('../config', () => ({
  loadConfig: () => loadConfig(),
}))

vi.mock('../carrier-service', () => ({
  loadRoutineCarriers: () => loadRoutineCarriers(),
}))

vi.mock('../known-user', () => ({
  ensureKnownUserId: () => ensureKnownUserId(),
}))

vi.mock('../synced-preferences', () => ({
  getSyncedPrefs: () => ({ values: {} }),
}))

vi.mock('../api-client', () => ({
  fetchProjects: vi.fn(async () => ({ success: true, data: [] })),
  fetchTaskById: vi.fn(async () => ({ success: false, error: 'not used' })),
  fetchTasks: vi.fn(async () => ({ success: true, data: [] })),
}))

vi.mock('@host/notify', () => ({
  isTaskClosedLocally: () => false,
  showNotification: (req: unknown) => showNotification(req),
  standaloneTasks: () => [],
}))

import { refreshRoutineReminders, stopNotifications } from '../notifications'

function routineCarrier(id: string, name: string, reminderMinutes: number): Record<string, unknown> {
  const payload: RoutinePayload = {
    version: 1,
    definition: {
      id,
      name,
      kind: 'HEALTH',
      healthSubtype: null,
      amount: '',
      unit: '',
      iconName: '',
      color: '',
      schedule: { type: 'calendar', weekdays: [], weekInterval: 1, anchorDate: '2026-10-01' },
      slots: [{ id: 's1', label: 'Morning', period: 'MORNING', reminderMinutes, reminderEnabled: true, followUpMinutes: 0 }],
      activeFrom: '2026-10-01',
      archived: false,
      createdAt: '2026-10-01T08:00:00.000Z',
      updatedAt: '2026-10-01T08:00:00.000Z',
      updatedBy: 'desktop',
    },
    occurrences: {},
    prunedBefore: '',
  }
  return {
    id: 10,
    title: name,
    description: upsertRoutineEnvelope('', payload),
    created_by: { id: 1 },
    project_id: 7,
  }
}

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((r) => {
    resolve = r
  })
  return { promise, resolve }
}

describe('refreshRoutineReminders async race hygiene', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 9, 12, 7, 0, 0, 0))
    showNotification.mockReset()
    loadConfig.mockReset()
    loadRoutineCarriers.mockReset()
    ensureKnownUserId.mockReset()
    loadConfig.mockReturnValue({
      notifications_enabled: true,
      standalone_mode: false,
      routines_enabled: true,
      notifications_sound: true,
    })
    ensureKnownUserId.mockResolvedValue(1)
  })

  afterEach(() => {
    stopNotifications()
    vi.useRealTimers()
  })

  it('does not arm timers when stopNotifications runs while loadRoutineCarriers is in flight', async () => {
    const pending = deferred<CarrierResult>()
    loadRoutineCarriers.mockReturnValueOnce(pending.promise)

    const inFlight = refreshRoutineReminders()
    stopNotifications()
    pending.resolve({ success: true, data: [routineCarrier('r1', 'Vitamins', 8 * 60)] })
    await inFlight

    await vi.advanceTimersByTimeAsync(2 * 60 * 60_000)
    expect(showNotification).not.toHaveBeenCalled()
  })

  it('ignores a slower earlier refresh when a newer refresh completes first', async () => {
    const first = deferred<CarrierResult>()
    const second = deferred<CarrierResult>()
    loadRoutineCarriers
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise)

    const p1 = refreshRoutineReminders()
    const p2 = refreshRoutineReminders()

    second.resolve({ success: true, data: [routineCarrier('r2', 'Fresh Routine', 8 * 60)] })
    await p2

    first.resolve({ success: true, data: [routineCarrier('r1', 'Stale Routine', 8 * 60)] })
    await p1

    await vi.advanceTimersByTimeAsync(2 * 60 * 60_000)
    expect(showNotification).toHaveBeenCalledTimes(1)
    expect(showNotification.mock.calls[0][0]).toMatchObject({ title: 'Fresh Routine' })
  })

  it('keeps previously armed timers when a later refresh fails to load carriers', async () => {
    loadRoutineCarriers
      .mockResolvedValueOnce({ success: true, data: [routineCarrier('r1', 'Vitamins', 8 * 60)] })
      .mockResolvedValueOnce({ success: false, error: 'offline' })

    await refreshRoutineReminders()
    await refreshRoutineReminders()

    await vi.advanceTimersByTimeAsync(2 * 60 * 60_000)
    expect(showNotification).toHaveBeenCalledTimes(1)
    expect(showNotification.mock.calls[0][0]).toMatchObject({ title: 'Vitamins' })
  })
})
