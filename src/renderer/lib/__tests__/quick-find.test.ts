import { describe, expect, it } from 'vitest'
import { collectCachedTasks, quickFindTasks } from '../quick-find'
import type { Task } from '../vikunja-types'

const task = (id: number, title: string, extra: Partial<Task> = {}) => ({ id, title, project_id: 1, description: '', ...extra }) as Task

describe('collectCachedTasks', () => {
  it('finds tasks in lists, in pages and in fields, each once', () => {
    const a = task(1, 'Call the plumber')
    const b = task(2, 'Buy milk')
    const found = collectCachedTasks([[a, b], { pages: [[b], [task(3, 'Pay rent')]] }, { tasks: [a] }, undefined, 'text'])
    expect(found.map((t) => t.id)).toEqual([1, 2, 3])
  })

  it('leaves out hidden metadata tasks', () => {
    const hidden = task(9, 'carrier', { description: '<!-- vicu-routine:archive:v1 -->' })
    expect(collectCachedTasks([[hidden, task(1, 'Real')]]).map((t) => t.id)).toEqual([1])
  })

  it('leaves out pending creates (negative temp ids) and tasks with a delete waiting', () => {
    const found = collectCachedTasks([[task(-3, 'Offline draft'), task(4, 'Deleted offline'), task(5, 'Kept')]], new Set([4]))
    expect(found.map((t) => t.id)).toEqual([5])
  })

  it('ignores things that only look like tasks', () => {
    expect(collectCachedTasks([[{ id: 'x', title: 'no' }, { id: 1 }], { id: 1, title: 'a', project_id: 1 }])).toEqual([])
  })
})

describe('quickFindTasks', () => {
  const plumber = task(1, 'Call the plumber about the kitchen leak')
  const milk = task(2, 'Buy milk')

  it('lists nothing for an empty query', () => {
    expect(quickFindTasks('  ', [plumber], [])).toEqual([])
  })

  it('answers from the cache before the server has replied', () => {
    expect(quickFindTasks('plumb', [plumber, milk], []).map((t) => t.id)).toEqual([1])
  })

  it('merges the server answer, each task once, the server copy winning', () => {
    const fresh = task(1, 'Call the plumber back')
    const other = task(3, 'Plumbing quote')
    const result = quickFindTasks('plumb', [plumber], [fresh, other])
    expect(result.map((t) => t.id).sort()).toEqual([1, 3])
    expect(result.find((t) => t.id === 1)?.title).toBe('Call the plumber back')
  })

  it('stops at the limit', () => {
    const many = Array.from({ length: 20 }, (_, i) => task(i + 1, `Plumber ${i}`))
    expect(quickFindTasks('plumber', many, [], 5)).toHaveLength(5)
  })

  it('drops cached-only tasks once the server has answered', () => {
    const deletedElsewhere = task(7, 'Plumber visit')
    const onServer = task(1, 'Call the plumber')
    expect(quickFindTasks('plumb', [deletedElsewhere, onServer], [], 8).map((t) => t.id).sort()).toEqual([1, 7])
    const answered = quickFindTasks('plumb', [deletedElsewhere, onServer], [onServer], 8, { serverAnswered: true })
    expect(answered.map((t) => t.id)).toEqual([1])
    expect(quickFindTasks('plumb', [deletedElsewhere], [], 8, { serverAnswered: true })).toEqual([])
  })

  it('never lists temp ids or tasks excluded because their delete waits to sync, even from the server', () => {
    const result = quickFindTasks('plumb', [task(-2, 'Plumber draft')], [plumber, task(3, 'Plumbing quote')], 8, { exclude: new Set([3]) })
    expect(result.map((t) => t.id)).toEqual([1])
  })

  it('lists open tasks before completed ones and keeps relevance order within each group', () => {
    const doneStart = task(1, 'Book: completed start match', { done: true })
    const doneMiddle = task(2, 'Read a book later', { done: true })
    const openMiddle = task(3, 'Filter world - book', { done: false })
    const openStart = task(4, 'Books, watchlist', { done: false })
    const result = quickFindTasks('book', [], [doneStart, doneMiddle, openMiddle, openStart], 8, { serverAnswered: true })
    expect(result.map((t) => t.id)).toEqual([4, 3, 1, 2])
  })

  it('does not let completed tasks crowd out open tasks at the limit', () => {
    const doneMatches = Array.from({ length: 6 }, (_, i) => task(i + 1, `Book done ${i}`, { done: true }))
    const openMatches = Array.from({ length: 4 }, (_, i) => task(i + 10, `Read book ${i}`, { done: false }))
    const result = quickFindTasks('book', [], [...doneMatches, ...openMatches], 5, { serverAnswered: true })
    expect(result.filter((t) => !t.done)).toHaveLength(4)
    expect(result.filter((t) => t.done)).toHaveLength(1)
    expect(result.map((t) => t.done)).toEqual([false, false, false, false, true])
  })
})
