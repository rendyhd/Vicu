import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, rmSync } from 'fs'
import { join } from 'path'
import { tmpdir } from 'os'
import type { ApiResult } from '../api-result'
import { CompletedRepeats, type RepeatRules } from '../offline/completed-repeats'
import { overlayPendingActions } from '../cache-overlay'
import { OfflineQueue } from '../offline/queue'
import { quickViewComplete, quickViewReopen } from '../offline/quick-actions'
import { replayQueue, type ReplayApi } from '../offline/replay'
import { taskWriteReply, taskWrites, writeTask } from '../offline/task-writes'
import type { UpdateAction } from '../offline/types'
import type { RepeatRule } from '../../shared/pro/prefs'
import { completedDueFor } from '../../shared/repeat-completion'
import type { RepeatPattern } from '../../shared/repeat-pattern'

// Pro's repeat rule (cross-app semantics 21.13) through the whole way a completion travels: the task
// write gate, the offline queue and the replay, against a small server that moves a repeating task on
// the way Vikunja does. The mobile app has the same cases in `RepeatRuleCompletionTest`.

interface ServerTask extends Record<string, unknown> {
  id: number
  done: boolean
  due_date: string | null
  repeat_after: number
  repeat_mode: number
  reminders: Array<{ reminder: string }>
}

const DAY = 86_400
/** `days` from today, at the end of the local day, the way a date-only due date is stored. */
const day = (days: number): string => {
  const now = new Date()
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + days, 23, 59, 59).toISOString()
}
const local = (iso: string): string => {
  const d = new Date(iso)
  const two = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`
}

const OFFLINE: ApiResult<never> = { success: false, error: 'net::ERR_INTERNET_DISCONNECTED' }
const LOST: ApiResult<never> = { success: false, error: 'Request timed out' }
const REFUSED: ApiResult<never> = { success: false, error: 'Invalid model', statusCode: 422 }

type Interfere = (patch: Record<string, unknown>) => { answer: ApiResult<never>; applied?: boolean } | null

class FakeVikunja {
  task: ServerTask = { id: 5, title: 'Water plants', done: false, due_date: day(0), repeat_after: DAY, repeat_mode: 0, reminders: [{ reminder: day(0) }] }
  offline = false
  /** Answers a patch instead of the server, having carried it out (`applied`) or not. */
  interfere: Interfere | null = null
  patches: Array<Record<string, unknown>> = []

  read = async (): Promise<ApiResult<unknown>> => (this.offline ? OFFLINE : { success: true, data: structuredClone(this.task) })

  update = async (_id: number, patch: Record<string, unknown>): Promise<ApiResult<unknown>> => {
    if (this.offline) return OFFLINE
    this.patches.push(patch)
    const interfered = this.interfere?.(patch)
    if (!interfered || interfered.applied) this.apply(patch)
    return interfered?.answer ?? { success: true, data: structuredClone(this.task) }
  }

  apply(patch: Record<string, unknown>): void {
    const was = this.task.done
    Object.assign(this.task, patch)
    if (patch.done !== true || was || (this.task.repeat_after === 0 && this.task.repeat_mode !== 1)) return
    const move = (iso: string): string => {
      const d = new Date(iso)
      if (this.task.repeat_mode === 1) return new Date(d.getFullYear(), d.getMonth() + 1, d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds()).toISOString()
      return new Date(d.getTime() + this.task.repeat_after * 1000).toISOString()
    }
    this.task.done = false
    if (this.task.due_date) this.task.due_date = move(this.task.due_date)
    this.task.reminders = this.task.reminders.map((r) => ({ reminder: move(r.reminder) }))
  }
}

describe('repeat rules at completion and Undo', () => {
  let dir: string
  let server: FakeVikunja
  let queue: OfflineQueue
  let completed: CompletedRepeats
  let rule: RepeatRule | null
  let pattern: RepeatPattern | null
  let proOn: boolean
  let ids = 0

  const rules: RepeatRules = {
    of: () => (proOn ? rule : null),
    apply: (_id, before, next) => {
      const gone = next === null ? pattern : null
      rule = next
      if (next === null) pattern = null
      return { before, after: next, pattern: gone }
    },
    restore: (_id, undo) => {
      if (JSON.stringify(rule) !== JSON.stringify(undo.after)) return
      rule = undo.before
      pattern ??= undo.pattern
    },
  }
  const api = () =>
    ({
      updateTask: server.update,
      fetchTaskById: server.read,
      createTask: async () => OFFLINE,
      repeatPattern: () => pattern,
      repeatRules: rules,
      completedRepeats: completed,
    }) as unknown as ReplayApi
  const openQueue = () => {
    const q = new OfflineQueue({ queuePath: join(dir, 'offline-queue.json'), attachmentsDir: join(dir, 'files'), newId: () => `q${++ids}` })
    q.load()
    return q
  }
  const write = async (patch: Record<string, unknown>, options: { completedDue?: string | null } = {}, canQueue = true) =>
    taskWriteReply(await writeTask({ queue }, taskWrites.update(queue, api(), 5, patch, 'Water plants', options), { queue: canQueue })) as unknown as Record<string, unknown>
  /** What ticking the task does, with the copy the app holds. */
  const complete = (held: Partial<ServerTask> = {}, canQueue = true) => write({ done: true }, { completedDue: completedDueFor({ ...server.task, ...held }) }, canQueue)
  /** What Undo does: the queue first, then the server. */
  const undo = async () => ((await queue.cancelChange(5, ['done'])) ? null : write({ done: false }))
  const sync = async () => {
    server.offline = false
    return replayQueue(queue, api())
  }
  const pending = () => queue.getPending() as UpdateAction[]

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'vicu-repeat-rules-'))
    server = new FakeVikunja()
    queue = openQueue()
    completed = new CompletedRepeats()
    rule = null
    pattern = null
    proOn = true
    vi.spyOn(console, 'warn').mockImplementation(() => {})
  })
  afterEach(() => {
    vi.restoreAllMocks()
    rmSync(dir, { recursive: true, force: true })
  })

  describe('online', () => {
    it('lowers the count', async () => {
      rule = { count: 3 }
      await complete()
      expect(server.patches).toEqual([{ done: true }])
      expect(server.task).toMatchObject({ done: false, due_date: day(1) })
      expect(rule).toEqual({ count: 2 })
    })

    it('turns the repeat off for the last of N times, and completes the task', async () => {
      rule = { count: 1 }
      const reply = await complete()
      expect(server.patches).toEqual([{ repeat_after: 0, repeat_mode: 0 }, { done: true }])
      expect(server.task).toMatchObject({ done: true, due_date: day(0), repeat_after: 0 })
      expect(reply.data).toMatchObject({ done: true })
      expect(rule).toBeNull()
    })

    it('ends when the next day is after the last one', async () => {
      rule = { until: local(day(0)) }
      await complete()
      expect(server.task.done).toBe(true)
      expect(rule).toBeNull()
    })

    it('skips missed dates', async () => {
      server.task.due_date = day(-4)
      rule = { catch_up: true }
      const reply = await complete()
      expect(server.task.due_date).toBe(day(0))
      expect(reply.data).toMatchObject({ due_date: day(0) })
      expect(rule).toEqual({ catch_up: true })
    })

    it('queues skipping missed dates that could not be sent', async () => {
      server.task.due_date = day(-4)
      rule = { catch_up: true, count: 5 }
      server.interfere = (patch) => ('due_date' in patch ? { answer: OFFLINE } : null)
      const reply = await complete()
      expect(reply.data).toMatchObject({ due_date: day(0) })
      expect(pending().map((a) => a.patch)).toEqual([{ due_date: day(0) }])
      server.interfere = null
      await sync()
      expect(server.task.due_date).toBe(day(0))
      expect(rule).toEqual({ catch_up: true, count: 4 })
    })

    it('leaves the rule alone while Pro is off', async () => {
      proOn = false
      rule = { count: 1 }
      await complete()
      expect(server.task).toMatchObject({ done: false, due_date: day(1) })
      expect(rule).toEqual({ count: 1 })
    })

    it('leaves the count alone for an occurrence completed elsewhere', async () => {
      const held = { due_date: day(0) }
      server.task.due_date = day(1)
      rule = { count: 3 }
      const reply = await complete(held)
      expect(reply.repeatSkipped).toBe(true)
      expect(server.patches).toEqual([])
      expect(rule).toEqual({ count: 3 })
      expect(completed.of(5)).toBeNull()
    })

    it('gives the repeat back when the server refuses the last completion', async () => {
      rule = { count: 1 }
      server.interfere = (patch) => (patch.done === true ? { answer: REFUSED } : null)
      const reply = await complete()
      expect(reply).toMatchObject({ success: false, statusCode: 422 })
      expect(server.task).toMatchObject({ done: false, repeat_after: DAY })
      expect(rule).toEqual({ count: 1 })
    })

    it('gives the repeat back to a caller that cannot queue', async () => {
      rule = { count: 1 }
      server.interfere = (patch) => (patch.done === true ? { answer: OFFLINE } : null)
      await complete({}, false)
      expect(server.task).toMatchObject({ done: false, repeat_after: DAY })
      expect(rule).toEqual({ count: 1 })
    })

    it('follows set days, and takes them along at the end', async () => {
      pattern = { kind: 'monthly-working', every: 1, day: -1 }
      server.task = { ...server.task, due_date: new Date(2026, 11, 31, 23, 59, 59).toISOString(), repeat_after: 0, repeat_mode: 1, reminders: [] }
      rule = { count: 2 }
      const jan = new Date(2027, 0, 29, 23, 59, 59).toISOString()
      await complete()
      expect(server.task).toMatchObject({ done: false, due_date: jan })
      expect(rule).toEqual({ count: 1 })

      await complete()
      expect(server.task).toMatchObject({ done: true, due_date: jan, repeat_mode: 0 })
      expect(rule).toBeNull()
      expect(pattern).toBeNull()

      await undo()
      expect(server.task).toMatchObject({ done: false, due_date: jan, repeat_mode: 1 })
      expect(rule).toEqual({ count: 1 })
      expect(pattern).toEqual({ kind: 'monthly-working', every: 1, day: -1 })
    })
  })

  describe('undo online', () => {
    it('puts the count, the dates and the reminders back, once', async () => {
      rule = { count: 3 }
      const before = structuredClone(server.task)
      await complete()
      server.patches = []
      const reply = await undo()
      expect(reply).toMatchObject({ success: true, repeatRestored: true })
      expect(server.patches).toEqual([{ due_date: day(0), reminders: [{ reminder: day(0) }] }])
      expect(server.task).toEqual(before)
      expect(rule).toEqual({ count: 3 })

      server.patches = []
      await undo()
      expect(server.patches).toEqual([{ done: false }])
      expect(rule).toEqual({ count: 3 })
    })

    it('works without Pro too', async () => {
      const before = structuredClone(server.task)
      await complete()
      await undo()
      expect(server.task).toEqual(before)
    })

    it('brings an ended repeat back', async () => {
      rule = { count: 1 }
      const before = structuredClone(server.task)
      await complete()
      const reply = await undo()
      expect(server.task).toEqual(before)
      expect(rule).toEqual({ count: 1 })
      // Completing it again is safe: it is the last occurrence again.
      expect(reply).not.toHaveProperty('repeatRestored')
    })

    it('also reopens a moved task that was completed for good since', async () => {
      await complete()
      server.task.done = true
      await undo()
      expect(server.task).toMatchObject({ done: false, due_date: day(0) })
    })

    it('leaves a task edited since alone, and its count', async () => {
      rule = { count: 3 }
      await complete()
      server.task.due_date = day(9)
      server.patches = []
      const reply = await undo()
      expect(server.patches).toEqual([])
      expect(reply).toMatchObject({ success: true, repeatRestored: true, data: { due_date: day(9) } })
      expect(rule).toEqual({ count: 2 })
    })

    it('keeps a rule chosen since', async () => {
      rule = { count: 3 }
      await complete()
      rule = { count: 10 }
      await undo()
      expect(server.task.due_date).toBe(day(0))
      expect(rule).toEqual({ count: 10 })
    })

    it('keeps a repeat chosen since for an ended one', async () => {
      rule = { count: 1 }
      await complete()
      server.task.repeat_after = 7 * DAY
      await undo()
      expect(server.task).toMatchObject({ done: false, repeat_after: 7 * DAY })
      expect(rule).toBeNull()
    })
  })

  describe('a completion made offline', () => {
    it('lowers the count once, when it is sent', async () => {
      rule = { count: 3 }
      server.offline = true
      expect(await complete()).toMatchObject({ queued: true })
      expect(rule).toEqual({ count: 3 })
      await sync()
      expect(server.task.due_date).toBe(day(1))
      expect(rule).toEqual({ count: 2 })
      await sync()
      expect(rule).toEqual({ count: 2 })
    })

    it('completes the task for the last occurrence, also after a restart', async () => {
      rule = { count: 1 }
      server.offline = true
      await complete()
      queue = openQueue()
      await sync()
      expect(server.patches).toEqual([{ repeat_after: 0, repeat_mode: 0 }, { done: true }])
      expect(server.task).toMatchObject({ done: true, repeat_after: 0, due_date: day(0) })
      expect(rule).toBeNull()
    })

    it('sends the edits made with it', async () => {
      rule = { count: 1 }
      server.offline = true
      await complete()
      await write({ title: 'Water all plants' })
      await sync()
      expect(server.task).toMatchObject({ done: true, title: 'Water all plants', repeat_after: 0 })
    })

    it('skips missed dates when it is sent', async () => {
      server.task.due_date = day(-4)
      rule = { catch_up: true }
      server.offline = true
      await complete()
      await sync()
      expect(server.task.due_date).toBe(day(0))
    })

    it('keeps only the move when the missed dates could not be skipped, ahead of later changes', async () => {
      server.task.due_date = day(-4)
      rule = { catch_up: true, count: 3 }
      server.offline = true
      await complete()
      server.interfere = (patch) => ('due_date' in patch ? { answer: OFFLINE } : null)
      expect(await sync()).toMatchObject({ applied: 0, stopped: 'network' })
      expect(pending()).toHaveLength(1)
      expect(pending()[0]).toMatchObject({ patch: { due_date: day(0) } })
      expect(pending()[0].completedDue).toBeUndefined()
      server.interfere = null
      await sync()
      expect(server.task.due_date).toBe(day(0))
      expect(rule).toEqual({ catch_up: true, count: 2 })
    })

    it('keeps the count when it is undone before it is sent', async () => {
      rule = { count: 1 }
      server.offline = true
      await complete()
      expect(await undo()).toBeNull()
      expect(pending()).toEqual([])
      await sync()
      expect(server.patches).toEqual([])
      expect(rule).toEqual({ count: 1 })
    })

    it('keeps the count when another device completed the occurrence', async () => {
      rule = { count: 3 }
      server.offline = true
      await complete()
      server.task.due_date = day(1)
      await sync()
      expect(server.patches).toEqual([])
      expect(rule).toEqual({ count: 3 })
    })

    it('can be undone after the queue was sent', async () => {
      rule = { count: 1 }
      const before = structuredClone(server.task)
      server.offline = true
      await complete()
      await sync()
      expect(server.task.done).toBe(true)
      await undo()
      expect(server.task).toEqual(before)
      expect(rule).toEqual({ count: 1 })
    })

    it('can be undone behind the one being sent', async () => {
      rule = { count: 3 }
      const before = structuredClone(server.task)
      server.offline = true
      await complete()
      server.interfere = (patch) => {
        // Undo arrives while the completion is on the wire: it queues behind it.
        if (patch.done === true) void queue.enqueueUpdate(5, { done: false })
        return null
      }
      await sync()
      server.interfere = null
      await sync()
      expect(server.task).toEqual(before)
      expect(rule).toEqual({ count: 3 })
    })
  })

  describe('undo offline', () => {
    it('of a moved repeat waits in the queue, also over a restart', async () => {
      rule = { count: 3 }
      const before = structuredClone(server.task)
      await complete()
      server.offline = true
      expect(await undo()).toMatchObject({ queued: true })
      expect(rule).toEqual({ count: 2 })
      queue = openQueue()
      completed = new CompletedRepeats()
      await sync()
      expect(server.task).toEqual(before)
      expect(rule).toEqual({ count: 3 })
    })

    it('of an ended repeat waits in the queue with the repeat, also over a restart', async () => {
      rule = { count: 1 }
      const before = structuredClone(server.task)
      await complete()
      server.offline = true
      await undo()
      // Quick View's cached list shows it repeating again in the meantime.
      expect(overlayPendingActions([structuredClone(server.task)], queue.getPending())).toMatchObject([{ id: 5, repeat_after: DAY }])
      queue = openQueue()
      completed = new CompletedRepeats()
      await sync()
      expect(server.task).toEqual(before)
      expect(rule).toEqual({ count: 1 })
    })

    it('and completing again offline does both, in order', async () => {
      rule = { count: 2 }
      await complete()
      server.offline = true
      await undo()
      await complete({ due_date: day(0) })
      expect(pending().map((a) => a.patch)).toEqual([{ done: false }, { done: true }])
      await sync()
      expect(server.task).toMatchObject({ done: false, due_date: day(1) })
      expect(rule).toEqual({ count: 1 })
    })

    it('keeps the undo when the completion after it is taken back', async () => {
      rule = { count: 1 }
      await complete()
      server.offline = true
      await undo()
      await complete({ repeat_after: DAY })
      expect(await queue.cancelChange(5, ['done'])).toBe(true)
      await sync()
      expect(server.task).toMatchObject({ done: false, repeat_after: DAY })
      expect(rule).toEqual({ count: 1 })
    })

    it('sends an edit made after it', async () => {
      await complete()
      server.offline = true
      await undo()
      await write({ due_date: day(3) })
      expect(pending()).toHaveLength(1)
      await sync()
      expect(server.task.due_date).toBe(day(3))
    })
  })

  describe('a completion that was cut off', () => {
    it('whose answer was lost lowers the count once', async () => {
      rule = { count: 3 }
      server.interfere = (patch) => (patch.done === true ? { answer: LOST, applied: true } : null)
      expect(await complete()).toMatchObject({ queued: true })
      expect(rule).toEqual({ count: 3 })
      server.interfere = null
      queue = openQueue()
      await sync()
      expect(server.task.due_date).toBe(day(1))
      expect(rule).toEqual({ count: 2 })
    })

    it('whose answer was lost for the last occurrence removes the rule', async () => {
      rule = { count: 1 }
      server.interfere = (patch) => (patch.done === true ? { answer: LOST, applied: true } : null)
      await complete()
      server.interfere = null
      await sync()
      expect(server.task).toMatchObject({ done: true, repeat_after: 0 })
      expect(rule).toBeNull()
      await undo()
      expect(server.task).toMatchObject({ done: false, repeat_after: DAY })
      expect(rule).toEqual({ count: 1 })
    })

    it('half way is finished by the queue', async () => {
      rule = { count: 1 }
      server.interfere = (patch) => (patch.done === true ? { answer: OFFLINE } : null)
      await complete()
      expect(server.task).toMatchObject({ done: false, repeat_after: 0 })
      expect(rule).toEqual({ count: 1 })
      server.interfere = null
      queue = openQueue()
      await sync()
      expect(server.task.done).toBe(true)
      expect(rule).toBeNull()
      await undo()
      expect(server.task).toMatchObject({ done: false, repeat_after: DAY })
      expect(rule).toEqual({ count: 1 })
    })

    it('half way and undone gives the repeat back', async () => {
      rule = { count: 1 }
      server.interfere = (patch) => (patch.done === true ? { answer: OFFLINE } : null)
      await complete()
      server.interfere = null
      expect(await undo()).toBeNull()
      await sync()
      expect(server.task).toMatchObject({ done: false, repeat_after: DAY })
      expect(rule).toEqual({ count: 1 })
    })

    it('half way and discarded gives the repeat back', async () => {
      rule = { count: 1 }
      server.interfere = (patch) => (patch.done === true ? { answer: OFFLINE } : null)
      await complete()
      server.interfere = null
      await queue.discardPending(pending().map((a) => a.id))
      await sync()
      expect(server.task).toMatchObject({ done: false, repeat_after: DAY })
    })

    it('in the replay and then refused gives the repeat back', async () => {
      rule = { count: 1 }
      server.offline = true
      await complete()
      server.interfere = (patch) => (patch.done === true ? { answer: REFUSED } : null)
      expect(await sync()).toMatchObject({ failed: 1 })
      expect(server.task).toMatchObject({ done: false, repeat_after: DAY })
      expect(rule).toEqual({ count: 1 })
    })
  })

  it('Quick View follows the rule and undoes it', async () => {
    rule = { count: 1 }
    const before = structuredClone(server.task)
    const deps = { queue, api: api(), notifyMainWindow: () => {} }
    await quickViewComplete(deps, 5, structuredClone(server.task))
    expect(server.task.done).toBe(true)
    expect(rule).toBeNull()
    await quickViewReopen(deps, 5, { ...structuredClone(server.task) })
    expect(server.task).toEqual(before)
    expect(rule).toEqual({ count: 1 })
  })
})
