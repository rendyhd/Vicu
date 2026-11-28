import { describe, expect, it } from 'vitest'
import { moveTargetInOrder, stepTarget } from '../subtask-moves'

describe('subtask moves within a shown part', () => {
  it('is the same index when the part is the whole order', () => {
    const order = [1, 2, 3, 4]
    expect(moveTargetInOrder(order, order, 4, 0)).toBe(0)
    expect(moveTargetInOrder(order, order, 1, 3)).toBe(3)
    expect(moveTargetInOrder(order, order, 2, 1)).toBeNull()
  })

  it('places an open subtask next to its new open neighbour when done ones sit in between', () => {
    // Order 1 (open), 2 (done), 3 (open), 4 (open); shown open part 1, 3, 4.
    const order = [1, 2, 3, 4]
    const open = [1, 3, 4]
    // 4 to the top of the open part: before 1.
    expect(moveTargetInOrder(order, open, 4, 0)).toBe(0)
    // 1 to the bottom of the open part: after 4, the end of the order.
    expect(moveTargetInOrder(order, open, 1, 2)).toBe(3)
    // 4 up one: before 3, after the done 2.
    expect(moveTargetInOrder(order, open, 4, 1)).toBe(2)
  })

  it('refuses a subtask that is not in the part or an index outside it', () => {
    expect(moveTargetInOrder([1, 2], [1], 2, 0)).toBeNull()
    expect(moveTargetInOrder([1, 2], [1, 2], 1, 2)).toBeNull()
  })

  it('steps to the top, up, down and to the bottom only where the subtask can go', () => {
    const part = [5, 6, 7]
    expect(stepTarget(part, 6, 'top')).toBe(0)
    expect(stepTarget(part, 6, 'up')).toBe(0)
    expect(stepTarget(part, 6, 'down')).toBe(2)
    expect(stepTarget(part, 6, 'bottom')).toBe(2)
    expect(stepTarget(part, 5, 'top')).toBeNull()
    expect(stepTarget(part, 5, 'up')).toBeNull()
    expect(stepTarget(part, 7, 'down')).toBeNull()
    expect(stepTarget(part, 7, 'bottom')).toBeNull()
    expect(stepTarget(part, 9, 'top')).toBeNull()
  })
})
