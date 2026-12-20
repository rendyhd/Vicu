import { describe, expect, it } from 'vitest'
import { emptyLedger, mergeLedger, remapLedgerTaskId, setLedgerRecord, type StandardWorkValue } from '../ledger'
import {
  firstWorkdayOfMonth,
  isStandardDueToday,
  lastWorkdayOfMonth,
  monthlyStability,
  periodKeyOf,
  recentHistory,
  recentStandardDeviations,
  standardsOf,
  weekStartMonday,
  withDeviationAdded,
  withOutOfOffice,
  withPdcaAdded,
  withPdcaResolved,
  withRunToggled,
  withStandardVersionBumped,
  withStepToggled,
} from '../standard-work'

const baseStandard = (overrides: Partial<StandardWorkValue> = {}): StandardWorkValue => ({
  title: 'Morning Tier-2 Gemba walk',
  cadence: 'daily',
  version: 1,
  updated_on: '2026-12-01',
  steps: [
    { id: 's1', text: 'Check safety board' },
    { id: 's2', text: 'Walk cells A-C' },
  ],
  ...overrides,
})

describe('Leader Standard Work pure logic', () => {
  it('computes period keys across daily, weekly and monthly cadences', () => {
    expect(weekStartMonday('2026-12-02')).toBe('2026-11-30') // Wednesday -> Monday Nov 30
    expect(periodKeyOf('daily', '2026-12-02')).toBe('2026-12-02')
    expect(periodKeyOf('weekly', '2026-12-02')).toBe('2026-11-30')
    expect(periodKeyOf('monthly', '2026-12-02')).toBe('2026-12')
  })

  it('finds first and last workdays of a month', () => {
    // Nov 2026: Nov 1 is Sunday -> first workday is Monday Nov 2; Nov 30 is Monday -> last workday Nov 30
    expect(firstWorkdayOfMonth(2026, 11)).toBe('2026-11-02')
    expect(lastWorkdayOfMonth(2026, 11)).toBe('2026-11-30')
    // Oct 2026: Oct 31 is Saturday -> last workday is Friday Oct 30
    expect(lastWorkdayOfMonth(2026, 10)).toBe('2026-10-30')
  })

  it('respects workdays and out-of-office for due-today checks', () => {
    const daily = baseStandard({ cadence: 'daily' })
    expect(isStandardDueToday(daily, '2026-12-01')).toBe(true) // Tuesday
    expect(isStandardDueToday(daily, '2026-12-05')).toBe(false) // Saturday
    const ooo = withOutOfOffice(daily, '2026-12-01', '2026-12-01T08:00:00Z')
    expect(isStandardDueToday(ooo, '2026-12-01')).toBe(false)

    const weeklyFri = baseStandard({ cadence: 'weekly', weekday: 5 })
    expect(isStandardDueToday(weeklyFri, '2026-12-03')).toBe(false) // Thursday
    expect(isStandardDueToday(weeklyFri, '2026-12-04')).toBe(true) // Friday

    const monthlyFirst = baseStandard({ cadence: 'monthly', month_rule: 'first_workday' })
    expect(isStandardDueToday(monthlyFirst, '2026-11-02')).toBe(true)
    expect(isStandardDueToday(monthlyFirst, '2026-11-03')).toBe(true) // still open after target
    const doneMonthly = withRunToggled(monthlyFirst, '2026-11-02', '2026-11-02T09:00:00Z')
    expect(isStandardDueToday(doneMonthly, '2026-11-03')).toBe(false)
  })

  it('toggles steps, runs, deviations, PDCA ideas and bumps standard version', () => {
    let sw = baseStandard()
    sw = withStepToggled(sw, '2026-12-01', 's1')
    expect(sw.runs?.['2026-12-01']?.checked_steps).toEqual(['s1'])

    sw = withRunToggled(sw, '2026-12-01', '2026-12-01T08:30:00Z')
    expect(sw.runs?.['2026-12-01']?.status).toBe('done')

    // Unchecking a completed run preserves checked_steps under status 'open'.
    sw = withRunToggled(sw, '2026-12-01', '2026-12-01T08:35:00Z')
    expect(sw.runs?.['2026-12-01']?.status).toBe('open')
    expect(sw.runs?.['2026-12-01']?.checked_steps).toEqual(['s1'])
    sw = withRunToggled(sw, '2026-12-01', '2026-12-01T08:40:00Z')
    expect(sw.runs?.['2026-12-01']?.status).toBe('done')

    sw = withDeviationAdded(
      sw,
      '2026-12-02',
      { id: 'd1', at: '2026-12-02', text: 'Scanner failed', task_id: -5 },
      '2026-12-02T08:30:00Z',
    )
    expect(sw.runs?.['2026-12-02']?.status).toBe('deviation')
    expect(sw.deviations).toHaveLength(1)

    sw = withPdcaAdded(sw, { id: 'p1', at: '2026-12-02', text: 'Add backup scanner' })
    sw = withPdcaResolved(sw, 'p1', '2026-12-03')
    expect(sw.pdca?.[0]?.resolved).toBe('2026-12-03')

    sw = withStandardVersionBumped(sw, {
      steps: [...sw.steps, { id: 's3', text: 'Check handover QR' }],
      changeNote: 'Prevent missed shift handovers',
      today: '2026-12-03',
    })
    expect(sw.version).toBe(2)
    expect(sw.steps).toHaveLength(3)
    expect(sw.change_note).toBe('Prevent missed shift handovers')
  })

  it('computes calm monthly stability counts and recent history excluding weekends and OOO', () => {
    let sw = baseStandard()
    sw = withRunToggled(sw, '2026-12-01', '2026-12-01T08:30:00Z') // Tue done
    sw = withOutOfOffice(sw, '2026-12-02', '2026-12-02T08:30:00Z') // Wed OOO
    sw = withDeviationAdded(sw, '2026-12-03', { id: 'd1', at: '2026-12-03', text: 'Red tag' }, '2026-12-03T08:30:00Z') // Thu dev
    sw = withPdcaAdded(sw, { id: 'p1', at: '2026-12-03', text: 'Improve layout' })

    const stability = monthlyStability([{ id: 'sw1', value: sw }], '2026-12-04') // Fri open
    // Dec 1 (done), Dec 2 (OOO excluded), Dec 3 (dev counts handled), Dec 4 (open) => 2 of 3 workdays
    expect(stability).toEqual({ doneWorkdays: 2, totalWorkdays: 3, deviations: 1, openPdca: 1 })

    const hist = recentHistory(sw, '2026-12-04', undefined, 4)
    expect(hist).toEqual(['done', 'ooo', 'deviation', 'open'])

    const devs = recentStandardDeviations([{ id: 'sw1', value: sw }], '2026-12-04', 7)
    expect(devs).toHaveLength(1)
    expect(devs[0].deviation.text).toBe('Red tag')
  })

  it('merges and remaps task ids inside the Pro ledger', () => {
    const sw = withDeviationAdded(
      baseStandard(),
      '2026-12-01',
      { id: 'd1', at: '2026-12-01', text: 'Fix guard', task_id: -10 },
      '2026-12-01T09:00:00Z',
    )
    const a = setLedgerRecord(emptyLedger(), 'standards', 'sw1', sw, 'dev-a', 100)
    const b = setLedgerRecord(emptyLedger(), 'standards', 'sw2', baseStandard({ title: 'Weekly audit', cadence: 'weekly' }), 'dev-b', 200)
    const merged = mergeLedger(a, b)
    expect(standardsOf(merged).map((s) => s.id)).toEqual(['sw1', 'sw2'])

    const remapped = remapLedgerTaskId(merged, -10, 42)
    expect(remapped.standards.sw1?.value?.deviations?.[0]?.task_id).toBe(42)
  })
})
