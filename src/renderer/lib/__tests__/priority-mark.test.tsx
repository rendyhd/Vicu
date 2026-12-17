import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { PriorityMark } from '@/components/shared/PriorityMark'

describe('PriorityMark', () => {
  it('draws nothing for priority 0', () => {
    expect(renderToStaticMarkup(<PriorityMark priority={0} />)).toBe('')
  })

  it('names each level and uses its dot, all five', () => {
    const expected: [number, string, string][] = [
      [1, 'Low priority', '--priority-dot-low'],
      [2, 'Medium priority', '--priority-dot-medium'],
      [3, 'High priority', '--priority-dot-high'],
      [4, 'Urgent priority', '--priority-dot-urgent'],
      [5, 'Do now priority', '--priority-dot-urgent'],
    ]
    for (const [priority, name, fill] of expected) {
      const html = renderToStaticMarkup(<PriorityMark priority={priority} />)
      expect(html).toContain(`aria-label="${name}"`)
      expect(html).toContain('role="img"')
      expect(html).toContain(`fill="var(${fill})"`)
    }
  })

  it('hides a decorative mark from assistive technology', () => {
    const html = renderToStaticMarkup(<PriorityMark priority={3} decorative />)
    expect(html).toContain('aria-hidden="true"')
    expect(html).not.toContain('aria-label')
  })
})
