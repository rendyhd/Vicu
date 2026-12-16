import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { OfflineQueue } from '../offline/queue'
import { replayQueue, type ReplayApi } from '../offline/replay'
import { deleteTasks, taskWrites, writeTask } from '../offline/task-writes'
import type { ApiResult } from '../api-result'

// A delete is in the queue file before its request goes out, and a task goes together with its
// subtasks (Vicu-Mobile#140: a server that accepts the connection and never answers cost 10 s per
// task, and quitting meanwhile lost the delete).

const ok: ApiResult<unknown> = { success: true, data: null }
const timeout: ApiResult<unknown> = { success: false, error: 'Request timed out' }
const family = [{ id: 7, title: 'Sub 2' }, { id: 6, title: 'Sub 1' }, { id: 5, title: 'Parent' }]

describe('deleteTasks', () => {
  let dir: string
  let queue: OfflineQueue
  let sent: number[]
  let answers: Array<(result: ApiResult<unknown>) => void>
  let counted: number[]

  const open = (): OfflineQueue => {
    const q = new OfflineQueue({ queuePath: join(dir, 'queue.json'), attachmentsDir: join(dir, 'files') })
    q.load()
    return q
  }
  const api = {
    deleteTask: (id: number) => {
      sent.push(id)
      return new Promise<ApiResult<unknown>>((resolve) => answers.push(resolve))
    },
  }
  const start = (targets: ReadonlyArray<{ id: number; title?: string }>) => deleteTasks({ queue }, api, targets, { queue: true })
  const request = (count: number) => expect.poll(() => sent.length).toBe(count)

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'vicu-deletes-'))
    queue = open()
    sent = []
    answers = []
    counted = []
    queue.onChange(() => counted.push(queue.counts().pending))
  })
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  it('has every delete on disk while the first request is on its way', async () => {
    const run = start(family)
    await request(1)

    const afterCrash = open()
    expect(afterCrash.getPending().map((a) => a.type === 'delete' && a.taskId)).toEqual([7, 6, 5])
    expect(afterCrash.counts().pending).toBe(3)

    answers[0](timeout)
    await run
  })

  it('never shows a delete as waiting while the server answers', async () => {
    const run = start(family)
    for (let i = 0; i < 3; i++) {
      await request(i + 1)
      expect(queue.snapshot().pending).toEqual([])
      answers[i](ok)
    }
    expect(await run).toEqual({ outcome: { kind: 'sent', result: { success: true, data: null } }, deleted: [7, 6, 5] })
    expect(sent).toEqual([7, 6, 5])
    expect(queue.getPending()).toEqual([])
    expect(open().getPending()).toEqual([])
    expect(Math.max(0, ...counted)).toBe(0)
  })

  it('waits for one timeout only, and then all of them wait in order', async () => {
    const run = start(family)
    await request(1)
    answers[0](timeout)

    expect(await run).toEqual({ outcome: { kind: 'queued', reason: 'unreachable' }, deleted: [] })
    expect(sent).toEqual([7])
    expect(queue.counts().pending).toBe(3)

    const replayed: number[] = []
    const replayApi = { deleteTask: async (id: number) => (replayed.push(id), ok) } as unknown as ReplayApi
    await replayQueue(queue, replayApi)
    expect(replayed).toEqual([7, 6, 5])
    expect(queue.counts().pending).toBe(0)
  })

  it('a replay leaves a delete alone whose own request is on its way', async () => {
    const run = start([{ id: 5 }])
    await request(1)
    const event = await replayQueue(queue, {} as ReplayApi)
    expect(event).toMatchObject({ applied: 0, failed: 0, stopped: null })
    answers[0](ok)
    await run
  })

  it('a refusal stops there and leaves nothing behind', async () => {
    const run = start(family)
    await request(1)
    answers[0]({ success: false, error: 'Forbidden', statusCode: 403 })
    expect(await run).toMatchObject({ outcome: { kind: 'refused', result: { statusCode: 403 } }, deleted: [] })
    expect(sent).toEqual([7])
    expect(queue.getPending()).toEqual([])
    expect(open().getPending()).toEqual([])
  })

  it('a task another device deleted already counts as deleted', async () => {
    const run = start([{ id: 5 }])
    await request(1)
    answers[0]({ success: false, error: 'Not found', statusCode: 404 })
    expect(await run).toMatchObject({ outcome: { kind: 'sent' }, deleted: [5] })
    expect(queue.getPending()).toEqual([])
  })

  it('a save that fails after the delete does not come back as a change', async () => {
    let failSave: (result: ApiResult<unknown>) => void = () => {}
    const updateTask = () => new Promise<ApiResult<unknown>>((resolve) => { failSave = resolve })
    const save = writeTask({ queue }, taskWrites.update(queue, { updateTask }, 5, { title: 'B' }), { queue: true })
    const run = start([{ id: 5 }])
    await expect.poll(() => queue.getPending().length).toBe(1)

    failSave(timeout)
    await save
    await request(1)
    answers[0](ok)
    await run
    expect(queue.getPending()).toEqual([])
  })

  it('a task with changes waiting joins them', async () => {
    await queue.enqueueUpdate(6, { title: 'Edited' })
    const run = start(family)
    await request(1)
    answers[0](timeout)
    expect((await run).outcome.kind).toBe('queued')
    expect(queue.getPending().map((a) => a.type)).toEqual(['delete', 'delete', 'delete'])
  })
})
