import { describe, expect, it } from 'vitest'
import {
  RECURRENCE_DAY,
  RECURRENCE_WEEK,
  RECURRENCE_YEAR,
  buildCleanRepeatRule,
  defaultUntilDate,
  detectPickerPreset,
  detectRecurrencePreset,
  draftFromRecurrence,
  dueLocalDateOf,
  formatDraftSummary,
  formatPresetHints,
  formatRecurrenceChipLabel,
  getPresetValues,
  ordinalDay,
  recurrenceFromDraft,
  type RecurrenceDraft,
} from '../recurrence'
import { dateOnlyDue } from '../due-dates'

const TUE_DEC_1 = dateOnlyDue('2026-12-01')

describe('recurrence presets & picker detection', () => {
  it('detects all four standard presets including yearly', () => {
    expect(detectRecurrencePreset(0, 0)).toBe('none')
    expect(detectRecurrencePreset(RECURRENCE_DAY, 0)).toBe('daily')
    expect(detectRecurrencePreset(RECURRENCE_WEEK, 0)).toBe('weekly')
    expect(detectRecurrencePreset(0, 1)).toBe('monthly')
    expect(detectRecurrencePreset(RECURRENCE_YEAR, 0)).toBe('yearly')
    expect(detectRecurrencePreset(2 * RECURRENCE_WEEK, 0)).toBe('custom')
    expect(detectRecurrencePreset(RECURRENCE_DAY, 2)).toBe('custom')
  })

  it('highlights Custom in the picker when a Pro repeat rule is active', () => {
    expect(detectPickerPreset(RECURRENCE_WEEK, 0, null, true)).toBe('weekly')
    expect(detectPickerPreset(RECURRENCE_WEEK, 0, { count: 3 }, false)).toBe('weekly')
    expect(detectPickerPreset(RECURRENCE_WEEK, 0, { count: 3 }, true)).toBe('custom')
    expect(detectPickerPreset(RECURRENCE_WEEK, 0, { catch_up: true }, true)).toBe('custom')
    expect(detectPickerPreset(0, 1, { until: '2027-03-01' }, true)).toBe('custom')
    expect(detectPickerPreset(0, 0, { count: 3 }, true)).toBe('none')
  })

  it('returns Vikunja values for each quick preset', () => {
    expect(getPresetValues('daily')).toEqual({ repeat_after: RECURRENCE_DAY, repeat_mode: 0 })
    expect(getPresetValues('weekly')).toEqual({ repeat_after: RECURRENCE_WEEK, repeat_mode: 0 })
    expect(getPresetValues('monthly')).toEqual({ repeat_after: 0, repeat_mode: 1 })
    expect(getPresetValues('yearly')).toEqual({ repeat_after: RECURRENCE_YEAR, repeat_mode: 0 })
  })
})

describe('draft conversion & normalization', () => {
  it('round-trips days, weeks, months, years, and completion schedules', () => {
    const weekly = draftFromRecurrence(2 * RECURRENCE_WEEK, 2, { count: 4 }, '2026-12-01')
    expect(weekly).toEqual({
      interval: 2,
      unit: 'weeks',
      anchor: 'completion',
      ends: 'count',
      until: '2027-01-01',
      count: 4,
      catchUp: false,
    })
    expect(recurrenceFromDraft(weekly, true)).toEqual({
      repeat_after: 2 * RECURRENCE_WEEK,
      repeat_mode: 2,
      rule: { count: 4 },
    })

    const yearly = draftFromRecurrence(3 * RECURRENCE_YEAR, 0, { until: '2030-01-01', catch_up: true }, '2026-12-01')
    expect(yearly.unit).toBe('years')
    expect(yearly.interval).toBe(3)
    expect(recurrenceFromDraft(yearly, true)).toEqual({
      repeat_after: 3 * RECURRENCE_YEAR,
      repeat_mode: 0,
      rule: { until: '2030-01-01', catch_up: true },
    })
  })

  it('forces monthly to mode 1 with repeat_after 0 while keeping catch_up allowed', () => {
    const draft: RecurrenceDraft = {
      interval: 3,
      unit: 'months',
      anchor: 'completion',
      ends: 'until',
      until: '2027-06-01',
      count: 5,
      catchUp: true,
    }
    expect(recurrenceFromDraft(draft, true)).toEqual({
      repeat_after: 0,
      repeat_mode: 1,
      rule: { until: '2027-06-01', catch_up: true },
    })
  })

  it('strips catch_up when saving a completion-anchored schedule', () => {
    const draft: RecurrenceDraft = {
      interval: 5,
      unit: 'days',
      anchor: 'completion',
      ends: 'never',
      until: '2027-01-01',
      count: 5,
      catchUp: true,
    }
    expect(recurrenceFromDraft(draft, true)).toEqual({
      repeat_after: 5 * RECURRENCE_DAY,
      repeat_mode: 2,
      rule: null,
    })
  })

  it('preserves unknown synced fields when writing a Pro rule and clears to null when empty', () => {
    const preserved = buildCleanRepeatRule(
      { ends: 'count', count: 3, catchUp: false },
      { future_flag: 'keep' },
    )
    expect(preserved).toEqual({ future_flag: 'keep', count: 3 })
    expect(buildCleanRepeatRule({ ends: 'never', catchUp: false }, { future_flag: 'keep' })).toBeNull()
  })

  it('clamps defaultUntilDate on shorter target months', () => {
    expect(defaultUntilDate('2026-01-31')).toBe('2026-02-28')
    expect(defaultUntilDate('2026-12-15')).toBe('2027-01-15')
  })
})

describe('contextual hints, summary sentences, and chip labels', () => {
  it('computes ordinal days in English and plain digits in other locales', () => {
    expect(ordinalDay(1, 'en-US')).toBe('1st')
    expect(ordinalDay(2, 'en-US')).toBe('2nd')
    expect(ordinalDay(3, 'en-US')).toBe('3rd')
    expect(ordinalDay(11, 'en-US')).toBe('11th')
    expect(ordinalDay(21, 'en-US')).toBe('21st')
    expect(ordinalDay(24, 'en-US')).toBe('24th')
    expect(ordinalDay(1, 'nl-NL')).toBe('1')
  })

  it('returns contextual hints from the task due date and fallbacks without one', () => {
    expect(dueLocalDateOf(TUE_DEC_1)).toBe('2026-12-01')
    expect(dueLocalDateOf('0001-01-01T00:00:00Z')).toBeNull()

    const withDue = formatPresetHints(TUE_DEC_1, undefined, 'en-US')
    expect(withDue).toEqual({
      daily: 'Every day',
      weekly: 'Every Tuesday',
      monthly: 'On the 1st',
      yearly: 'Dec 1',
    })

    const withoutDue = formatPresetHints(null, undefined, 'en-US')
    expect(withoutDue).toEqual({
      daily: 'Every day',
      weekly: 'Every 7 days',
      monthly: 'Same day each month',
      yearly: 'Every 365 days',
    })
  })

  it('builds plain-English summaries for due-date, completion, monthly, and Pro rules', () => {
    const weeklyPro: RecurrenceDraft = {
      interval: 2,
      unit: 'weeks',
      anchor: 'due',
      ends: 'count',
      until: '2027-03-01',
      count: 5,
      catchUp: true,
    }
    expect(formatDraftSummary(weeklyPro, TUE_DEC_1, true, undefined, 'en-US', '2026-12-01')).toBe(
      'Repeats every 2 weeks on Tuesday, 5 times total · skips missed dates.',
    )

    const monthly: RecurrenceDraft = {
      interval: 4,
      unit: 'months',
      anchor: 'completion',
      ends: 'until',
      until: '2027-03-01',
      count: 5,
      catchUp: false,
    }
    expect(formatDraftSummary(monthly, TUE_DEC_1, true, undefined, 'en-US', '2026-12-01')).toBe(
      'Repeats every month on the 1st, until Mar 1, 2027.',
    )

    const completion: RecurrenceDraft = {
      interval: 3,
      unit: 'days',
      anchor: 'completion',
      ends: 'count',
      until: '2027-03-01',
      count: 1,
      catchUp: true, // ignored in completion mode
    }
    expect(formatDraftSummary(completion, TUE_DEC_1, true, undefined, 'en-US', '2026-12-01')).toBe(
      'Repeats 3 days after you complete it, final occurrence.',
    )
  })

  it('formats compact chip labels with completion and Pro end badges', () => {
    expect(formatRecurrenceChipLabel(RECURRENCE_WEEK, 0, null, true, undefined, 'en-US', '2026-12-01')).toBe('Weekly')
    expect(formatRecurrenceChipLabel(RECURRENCE_YEAR, 0, null, true, undefined, 'en-US', '2026-12-01')).toBe('Yearly')
    expect(formatRecurrenceChipLabel(3 * RECURRENCE_DAY, 2, { count: 4 }, true, undefined, 'en-US', '2026-12-01')).toBe(
      'Every 3 days · after done (4 left)',
    )
    expect(formatRecurrenceChipLabel(0, 1, { until: '2026-12-31' }, true, undefined, 'en-US', '2026-12-01')).toBe(
      'Monthly · until Dec 31',
    )
  })
})
