import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ROW_DATES_MAX_SHARE, datesStepDown } from '../row-dates'

describe('row dates (design system 4)', () => {
  it('uses the share of the design tokens', () => {
    const tokens = JSON.parse(readFileSync(join(process.cwd(), 'test-fixtures', 'design-tokens-v1.json'), 'utf8')) as {
      rowDates: { maxShare: number }
    }
    expect(ROW_DATES_MAX_SHARE).toBe(tokens.rowDates.maxShare)
  })

  it('steps down past the share only', () => {
    expect(datesStepDown(400, 1000)).toBe(false)
    expect(datesStepDown(401, 1000)).toBe(true)
  })

  it('keeps no dates and an unmeasured row where they are', () => {
    expect(datesStepDown(0, 100)).toBe(false)
    expect(datesStepDown(50, 0)).toBe(false)
  })
})
