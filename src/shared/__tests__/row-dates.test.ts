import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { formatDateDisplay, type DateContext } from '../date-display'
import { datesGoBelow, dueDateForm, rowDateForm, type RowDateForm } from '../row-dates'

describe('row dates (design system 4)', () => {
  const tokens = JSON.parse(readFileSync(join(process.cwd(), 'test-fixtures', 'design-tokens-v1.json'), 'utf8')) as {
    rowDates: {
      forms: Array<{ context: DateContext; days: number; hasTime: boolean; form: RowDateForm | null }>
      vectors: Array<{ name: string; phrases: RowDateForm[]; below: boolean }>
    }
  }
  const { forms, vectors } = tokens.rowDates
  const now = new Date(2026, 9, 7, 9, 30)
  const dueOn = (days: number, hasTime: boolean) => (hasTime ? new Date(2026, 9, 7 + days, 15, 0) : new Date(2026, 9, 7 + days, 23, 59, 59))

  it('has the vectors', () => {
    expect(forms.length).toBeGreaterThanOrEqual(18)
    expect(vectors.length).toBeGreaterThanOrEqual(8)
  })

  for (const vector of vectors) {
    it(`${vector.name}: ${vector.below ? 'below' : 'beside'} the title`, () => {
      expect(datesGoBelow(vector.phrases)).toBe(vector.below)
    })
  }

  for (const { context, days, hasTime, form } of forms) {
    it(`${context}, ${days} days, ${hasTime ? 'with' : 'without'} a time: ${form ?? 'nothing'}`, () => {
      expect(rowDateForm(context, days, hasTime)).toBe(form)
      // The form is about the text a row really shows: nothing to say means no text.
      const text = formatDateDisplay(context, dueOn(days, hasTime), now, !hasTime, { locale: 'en-US', hour12: true })
      expect(text === '').toBe(form === null)
    })
  }

  it('reads a stored due date', () => {
    expect(dueDateForm(dueOn(0, false).toISOString(), 'row', now)).toBe('day')
    expect(dueDateForm(dueOn(1, true).toISOString(), 'row', now)).toBe('dayAndTime')
    expect(dueDateForm(dueOn(0, true).toISOString(), 'row.inToday', now)).toBe('time')
    expect(dueDateForm('0001-01-01T00:00:00Z', 'row', now)).toBeNull()
    expect(dueDateForm(null, 'row', now)).toBeNull()
  })
})
