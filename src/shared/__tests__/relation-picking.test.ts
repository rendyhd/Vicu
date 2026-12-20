import { describe, expect, it } from 'vitest'
import { PICKABLE_KINDS, SHOWN_KINDS, relationGroups, relationRefusal, relationWrite } from '../relation-picking'

// Adding relations in the editor (cross-app semantics 3.10); Android has the same in RelationPickingTest.

const task = {
  id: 1,
  related_tasks: {
    blocked: [{ id: 2 }],
    blocking: [{ id: 3 }],
    related: [{ id: 4 }],
  },
}

describe('relation picking', () => {
  it('offers the kinds in the editor order, Blocked by first', () => {
    expect(PICKABLE_KINDS).toEqual(['blocked', 'blocking', 'related', 'precedes', 'follows', 'duplicateof', 'duplicates'])
    expect(SHOWN_KINDS.slice(-3)).toEqual(['parenttask', 'copiedfrom', 'copiedto'])
  })

  it('refuses the task itself, a relation it already has, and loops', () => {
    expect(relationRefusal(task, 1, 'related')).toBe('self')
    expect(relationRefusal(task, 2, 'blocked')).toBe('already')
    expect(relationRefusal(task, 4, 'related')).toBe('already')
    expect(relationRefusal(task, 3, 'blocked')).toBe('loop')
    expect(relationRefusal(task, 2, 'blocking')).toBe('loop')
    expect(relationRefusal(task, 5, 'blocked')).toBeNull()
    expect(relationRefusal(task, 2, 'related')).toBeNull()
    expect(relationRefusal({ id: 1 }, 2, 'blocked')).toBeNull()
  })

  it('writes Blocking as Blocked by on the other task', () => {
    expect(relationWrite(1, 'blocking', 9)).toEqual({ taskId: 9, kind: 'blocked', otherId: 1 })
    expect(relationWrite(1, 'blocked', 9)).toEqual({ taskId: 1, kind: 'blocked', otherId: 9 })
    expect(relationWrite(1, 'related', 9)).toEqual({ taskId: 1, kind: 'related', otherId: 9 })
  })

  it('groups in the shown order, unknown kinds last by name, never subtasks or empty groups', () => {
    const groups = relationGroups({
      zeta: [{ id: 8 }],
      related: [{ id: 4 }],
      subtask: [{ id: 5 }],
      blocked: [{ id: 2 }],
      alpha: [{ id: 7 }],
      follows: [],
      parenttask: [{ id: 6 }],
    })
    expect(groups.map((g) => g.kind)).toEqual(['blocked', 'related', 'parenttask', 'alpha', 'zeta'])
  })

  it('leaves out the kinds asked for (Blocked by while Pro shows After)', () => {
    expect(relationGroups(task.related_tasks, new Set(['blocked'])).map((g) => g.kind)).toEqual(['blocking', 'related'])
    expect(relationGroups(null)).toEqual([])
  })
})
