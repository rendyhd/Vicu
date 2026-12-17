import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { PRIORITY_DOT, PRIORITY_DOT_RIM, PRIORITY_DOT_SIZE, priorityMark, priorityMarkSvg } from '../priority-mark-svg'

// The priority dot follows design-tokens-v1.json `priority` (design system 3) and the names match
// Android's TaskRowSemantics.priorityDescription.
const tokens = JSON.parse(readFileSync(resolve(__dirname, '..', '..', '..', 'test-fixtures', 'design-tokens-v1.json'), 'utf8'))
const levels = tokens.priority.levels as Record<string, { mark: string; role: string; fill: string; rim: string }>
const cssVar = (role: string) => `--${role.replaceAll('.', '-')}`

describe('priority mark table', () => {
  it('matches the token file for every level', () => {
    expect(Object.keys(levels)).toEqual(['1', '2', '3', '4', '5'])
    for (const [level, def] of Object.entries(levels)) {
      const spec = priorityMark(Number(level))
      expect(def.mark).toBe('dot')
      expect(spec?.role, `role of ${level}`).toBe(def.role)
      for (const role of [def.role, def.fill, def.rim]) expect(role in tokens.roles, `${role} is a role`).toBe(true)
      expect(spec?.cssVar).toBe(cssVar(def.role))
      expect(spec?.fillVar).toBe(cssVar(def.fill))
      expect(spec?.rimVar).toBe(cssVar(def.rim))
    }
  })

  it('shows nothing for 0, negatives, out of range and non-integers', () => {
    for (const p of [0, -1, 6, 1.5, Number.NaN, null, undefined]) {
      expect(priorityMark(p as number)).toBeNull()
      expect(priorityMarkSvg(p as number)).toBe('')
    }
  })

  it('uses the spoken names of Android', () => {
    expect([1, 2, 3, 4, 5].map((p) => priorityMark(p)?.name)).toEqual([
      'Low priority',
      'Medium priority',
      'High priority',
      'Urgent priority',
      'Do now priority',
    ])
  })
})

describe('priority dot', () => {
  it('has the size and the edge of the token file, the edge inside it', () => {
    expect(PRIORITY_DOT_SIZE).toBe(tokens.priority.dot.size)
    expect(PRIORITY_DOT_RIM).toBe(tokens.priority.dot.rim)
    expect(2 * PRIORITY_DOT.r + PRIORITY_DOT_RIM).toBe(PRIORITY_DOT_SIZE)
  })

  it('draws the SVG string with a name, the fill and the edge of its level', () => {
    const svg = priorityMarkSvg(2)
    expect(svg).toContain('role="img"')
    expect(svg).toContain('aria-label="Medium priority"')
    expect(svg).toContain('fill="var(--priority-dot-medium)"')
    expect(svg).toContain('stroke="var(--priority-rim-medium)"')
  })

  it('is the same size for every level, and the same dot for 4 and 5', () => {
    const shape = (p: number) => priorityMarkSvg(p).replace(/aria-label="[^"]*"/, '').replace(/var\([^)]*\)/g, '')
    for (const p of [2, 3, 4, 5]) expect(shape(p)).toBe(shape(1))
    expect(priorityMarkSvg(5).replace('Do now priority', 'Urgent priority')).toBe(priorityMarkSvg(4))
  })

  it('scales to the requested size', () => {
    expect(priorityMarkSvg(1, 20)).toContain('width="20" height="20"')
  })
})
