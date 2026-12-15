import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { datesStepDown } from '../row-dates'

describe('row dates (design system 4)', () => {
  const tokens = JSON.parse(readFileSync(join(process.cwd(), 'test-fixtures', 'design-tokens-v1.json'), 'utf8')) as {
    rowDates: { vectors: Array<{ name: string; titleLinesBeside: number; titleLinesAlone: number; below: boolean }> }
  }

  it('has the vectors', () => {
    expect(tokens.rowDates.vectors.length).toBeGreaterThanOrEqual(5)
  })

  for (const vector of tokens.rowDates.vectors) {
    it(vector.name, () => {
      expect(datesStepDown(vector.titleLinesBeside, vector.titleLinesAlone)).toBe(vector.below)
    })
  }
})
