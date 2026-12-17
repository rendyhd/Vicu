import { describe, expect, it } from 'vitest'
import {
  RECURRENCE_DAY,
  RECURRENCE_WEEK,
  RECURRENCE_YEAR,
  buildCleanRepeatRule,
  defaultUntilDate,
  detectPickerPreset,
  detectRecurrencePreset,
  draftAnchor,
  draftFromRecurrence,
  draftNextDays,
  dueLocalDateOf,
  formatDraftSummary,
  formatPresetHints,
  formatRecurrenceChipLabel,
  getPresetValues,
  ordinalDay,
  presetChange,
  recurrenceFromDraft,
  type RecurrenceDraft,
} from '../recurrence'
import { dateOnlyDue } from '../due-dates'
import { WEEKDAYS_PATTERN, type RepeatPattern } from '../../../shared/repeat-pattern'

const TUE_DEC_1 = dateOnlyDue('2026-12-01')

/** The set days a draft starts with on Tuesday 1 December 2026. */
const SET_DAYS: Pick<RecurrenceDraft, 'days' | 'monthKind' | 'monthDate' | 'monthWeek' | 'monthWeekday' | 'monthWorking'> = { days: [2], monthKind: 'date', monthDate: 1, monthWeek: 1, monthWeekday: 2, monthWorking: -1 }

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
      ...SET_DAYS,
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
      pattern: null,
      rule: { count: 4 },
    })

    const yearly = draftFromRecurrence(3 * RECURRENCE_YEAR, 0, { until: '2030-01-01', catch_up: true }, '2026-12-01')
    expect(yearly.unit).toBe('years')
    expect(yearly.interval).toBe(3)
    expect(recurrenceFromDraft(yearly, true)).toEqual({
      repeat_after: 3 * RECURRENCE_YEAR,
      repeat_mode: 0,
      pattern: null,
      rule: { until: '2030-01-01', catch_up: true },
    })
  })

  it('repeats months from the due date and keeps catch_up allowed', () => {
    const draft: RecurrenceDraft = {
      ...SET_DAYS,
      interval: 1,
      unit: 'months',
      anchor: 'completion',
      ends: 'until',
      until: '2027-06-01',
      count: 5,
      catchUp: true,
    }
    expect(recurrenceFromDraft(draft, true, null, TUE_DEC_1)).toEqual({
      repeat_after: 0,
      repeat_mode: 1,
      pattern: null,
      rule: { until: '2027-06-01', catch_up: true },
    })
  })

  it('strips catch_up when saving a completion-anchored schedule', () => {
    const draft: RecurrenceDraft = {
      ...SET_DAYS,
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
      pattern: null,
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
      weekdays: 'Mon to Fri',
      lastWorking: 'Every month',
      weekly: 'Every Tuesday',
      monthly: 'On the 1st',
      yearly: 'December 1',
    })

    const withoutDue = formatPresetHints(null, undefined, 'en-US')
    expect(withoutDue).toEqual({
      daily: 'Every day',
      weekdays: 'Mon to Fri',
      lastWorking: 'Every month',
      weekly: 'Every 7 days',
      monthly: 'Same day each month',
      yearly: 'Every 365 days',
    })
  })

  it('builds plain-English summaries for due-date, completion, monthly, and Pro rules', () => {
    const weeklyPro: RecurrenceDraft = {
      ...SET_DAYS,
      interval: 2,
      unit: 'weeks',
      anchor: 'due',
      ends: 'count',
      until: '2027-03-01',
      count: 5,
      catchUp: true,
    }
    expect(formatDraftSummary(weeklyPro, TUE_DEC_1, true, undefined, 'en-US', '2026-12-01')).toBe(
      'Repeats every 2 weeks on Tuesday, 5 times total · skips missed dates',
    )

    const monthly: RecurrenceDraft = {
      ...SET_DAYS,
      interval: 4,
      unit: 'months',
      anchor: 'completion',
      ends: 'until',
      until: '2027-03-01',
      count: 5,
      catchUp: false,
    }
    expect(formatDraftSummary(monthly, TUE_DEC_1, true, undefined, 'en-US', '2026-12-01')).toBe(
      'Repeats every 4 months on the 1st, until Mar 1, 2027',
    )

    const completion: RecurrenceDraft = {
      ...SET_DAYS,
      interval: 3,
      unit: 'days',
      anchor: 'completion',
      ends: 'count',
      until: '2027-03-01',
      count: 1,
      catchUp: true, // ignored in completion mode
    }
    expect(formatDraftSummary(completion, TUE_DEC_1, true, undefined, 'en-US', '2026-12-01')).toBe(
      'Repeats 3 days after you complete it, final occurrence',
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

describe('set days (cross-app semantics section 27)', () => {
  const THU_DEC_31 = dateOnlyDue('2026-12-31')
  const NOW = new Date(2026, 11, 16, 10)
  const draft = (over: Partial<RecurrenceDraft>): RecurrenceDraft => ({ ...draftFromRecurrence(0, 0, null, '2026-12-16', null, THU_DEC_31), ...over })
  const summary = (over: Partial<RecurrenceDraft>) => formatDraftSummary(draft(over), THU_DEC_31, false, undefined, 'en-US', '2026-12-16')
  const workingDay = { kind: 'monthly-working' as const, every: 1, day: -1 }

  it('opens on the due day', () => {
    expect(draft({})).toMatchObject({ unit: 'weeks', interval: 1, days: [4], monthDate: 31, monthWeek: -1, monthWeekday: 4 })
    expect(draftFromRecurrence(0, 0, null, '2026-12-16')).toMatchObject({ days: [3], monthDate: 16, monthWeek: 3 })
  })

  it('reads a stored pattern back into the draft and saves the same one', () => {
    const patterns: Array<[number, number, RepeatPattern]> = [
      [RECURRENCE_DAY, 0, { kind: 'weekly', every: 1, days: [1, 4] }],
      [2 * RECURRENCE_WEEK, 0, { kind: 'weekly', every: 2, days: [1, 2, 3, 4, 5] }],
      [0, 1, { kind: 'monthly-date', every: 1, date: -1 }],
      [60 * RECURRENCE_DAY, 0, { kind: 'monthly-date', every: 2, date: 15 }],
      [0, 1, { kind: 'monthly-weekday', every: 1, week: 1, weekday: 1 }],
      [0, 1, workingDay],
    ]
    for (const [after, mode, pattern] of patterns) {
      const read = draftFromRecurrence(after, mode, null, '2026-12-16', pattern, THU_DEC_31)
      expect(recurrenceFromDraft(read, false, null, THU_DEC_31, NOW)).toMatchObject({ repeat_after: after, repeat_mode: mode, pattern })
    }
  })

  it('moves the due date to the first of the days, and only then', () => {
    expect(recurrenceFromDraft(draft({ days: [1, 4] }), false, null, THU_DEC_31, NOW)).not.toHaveProperty('due_date')
    expect(recurrenceFromDraft(draft({ days: [1] }), false, null, THU_DEC_31, NOW)).toMatchObject({
      repeat_after: RECURRENCE_WEEK,
      pattern: null,
      due_date: new Date(2027, 0, 4, 23, 59, 59).toISOString(),
    })
    expect(recurrenceFromDraft(draft({ days: [1, 5] }), false, null, null, NOW).due_date).toBe(dateOnlyDue('2026-12-18'))
  })

  it('gives the changes of the quick list', () => {
    expect(presetChange('weekdays', THU_DEC_31, null, NOW)).toEqual({ repeat_after: RECURRENCE_DAY, repeat_mode: 0, pattern: WEEKDAYS_PATTERN })
    expect(presetChange('lastWorking', TUE_DEC_1, null, NOW)).toEqual({ repeat_after: 0, repeat_mode: 1, pattern: workingDay, due_date: dateOnlyDue('2026-12-31') })
    expect(presetChange('monthly', TUE_DEC_1, null, NOW)).toEqual({ repeat_after: 0, repeat_mode: 1, pattern: null })
    expect(presetChange('monthly', THU_DEC_31, null, NOW)).toEqual({ repeat_after: 0, repeat_mode: 1, pattern: { kind: 'monthly-date', every: 1, date: 31 } })
    // On the 28th for February only: the 31st stays.
    const on31 = { kind: 'monthly-date' as const, every: 1, date: 31 }
    expect(presetChange('monthly', dateOnlyDue('2027-02-28'), on31, NOW)).toEqual({ repeat_after: 0, repeat_mode: 1, pattern: on31 })
    expect(formatPresetHints(dateOnlyDue('2027-02-28'), undefined, 'en-US', on31).monthly).toBe('On the 31st')
    expect(presetChange('weekly', null, null, NOW)).toEqual({ repeat_after: RECURRENCE_WEEK, repeat_mode: 0, pattern: null })
  })

  it('highlights the row of the quick list the pattern is', () => {
    expect(detectPickerPreset(RECURRENCE_DAY, 0, null, false, WEEKDAYS_PATTERN)).toBe('weekdays')
    expect(detectPickerPreset(0, 1, null, false, workingDay)).toBe('lastWorking')
    expect(detectPickerPreset(0, 1, null, false, { kind: 'monthly-date', every: 1, date: 31 })).toBe('monthly')
    expect(detectPickerPreset(0, 1, null, false, { kind: 'monthly-date', every: 1, date: -1 })).toBe('custom')
    expect(detectPickerPreset(0, 1, { count: 3 }, true, workingDay)).toBe('custom')
  })

  it('offers "completion" only where there are no set days to keep', () => {
    expect(draftAnchor(draft({ anchor: 'completion' }))).toBe('completion')
    expect(draftAnchor(draft({ anchor: 'completion', days: [1, 4] }))).toBe('due')
    expect(draftAnchor(draft({ anchor: 'completion', unit: 'months' }))).toBe('due')
  })

  it('says the days and the next dates', () => {
    expect(summary({ days: [1, 2, 3, 4, 5] })).toBe('Repeats every weekday')
    expect(summary({ days: [4, 1] })).toBe('Repeats every week on Monday and Thursday')
    expect(summary({ days: [0, 1, 3] })).toBe('Repeats every week on Mon, Wed and Sun')
    expect(summary({ days: [1, 2, 3, 4, 5], interval: 2 })).toBe('Repeats every 2 weeks on weekdays')
    expect(summary({ unit: 'months', monthKind: 'working' })).toBe('Repeats every month on the last working day')
    expect(summary({ unit: 'months', monthKind: 'weekday', monthWeek: 1, monthWeekday: 1 })).toBe('Repeats every month on the first Monday')
    expect(summary({ unit: 'months', monthDate: -1, interval: 3 })).toBe('Repeats every 3 months on the last day')
    expect(draftNextDays(draft({ unit: 'months', monthKind: 'working' }), THU_DEC_31)).toEqual(['2026-12-31', '2027-01-29', '2027-02-26'])
    expect(draftNextDays(draft({ days: [1] }), THU_DEC_31)).toEqual(['2027-01-04', '2027-01-11', '2027-01-18'])
    expect(draftNextDays(draft({ unit: 'days', interval: 3 }), THU_DEC_31)).toEqual(['2026-12-31', '2027-01-03', '2027-01-06'])
    expect(draftNextDays(draft({ anchor: 'completion' }), THU_DEC_31)).toEqual([])
    expect(draftNextDays(draft({ unit: 'days' }), null)).toEqual([])
  })

  it('names the pattern on a chip', () => {
    const chip = (pattern: RepeatPattern) => formatRecurrenceChipLabel(1, 0, null, false, undefined, 'en-US', undefined, pattern)
    expect(chip(WEEKDAYS_PATTERN)).toBe('Weekdays')
    expect(chip({ kind: 'weekly', every: 1, days: [1, 4] })).toBe('Mon, Thu')
    expect(chip({ kind: 'weekly', every: 2, days: [1, 4] })).toBe('Every 2 weeks on Monday and Thursday')
    expect(chip({ kind: 'monthly-weekday', every: 1, week: 1, weekday: 1 })).toBe('First Monday')
    expect(chip(workingDay)).toBe('Last working day')
    expect(chip({ kind: 'monthly-date', every: 1, date: -1 })).toBe('Last day of the month')
    expect(chip({ kind: 'monthly-date', every: 1, date: 31 })).toBe('Monthly')
    expect(chip({ kind: 'monthly-date', every: 2, date: 15 })).toBe('Every 2 months on the 15th')
  })
})
