import { describe, expect, it } from 'vitest'
import { dateOnlyDue } from '../due-dates'
import { parse } from '../task-parser'
import { applyTitleEditShortcuts } from '../title-edit-shortcuts'

// Thursday 12 November 2026, 10:00 local.
const NOW = new Date(2026, 10, 12, 10, 0, 0)
const PROJECTS = [
  { id: 10, title: 'Inbox' },
  { id: 20, title: 'Work' },
]
const PEOPLE = [{ id: 31, title: 'Jan de Vries', aliases: [] }]
const PRO_CONFIG = {
  enabled: true,
  syntaxMode: 'todoist' as const,
  pro: true,
  newPeople: false,
  suppressTypes: ['request' as const],
  locale: 'en-US',
}

describe('applyTitleEditShortcuts', () => {
  it('sets start_date when editing an existing task with "starts [date]" (issue #89)', () => {
    const task = { title: 'Write report', start_date: '', end_date: '' }
    const parsed = parse('Write report starts monday', PRO_CONFIG, NOW, [], PEOPLE)

    const result = applyTitleEditShortcuts({ task, parsed, projects: PROJECTS, pro: true })!

    expect(result.title).toBe('Write report')
    // Title is unchanged, so only start_date is patched.
    expect(result.changes).toEqual({
      start_date: new Date(2026, 10, 16, 0, 0, 0, 0).toISOString(),
    })
  })

  it('names the set days of a repeat, null for a plain one and nothing without one (section 27)', () => {
    const task = { title: 'Expenses', start_date: '', end_date: '' }
    const apply = (text: string) => applyTitleEditShortcuts({ task, parsed: parse(text, PRO_CONFIG, NOW, [], PEOPLE), projects: PROJECTS, pro: true })!
    const working = apply('Expenses every last working day')
    expect(working.pattern).toEqual({ kind: 'monthly-working', every: 1, day: -1 })
    expect(working.changes).toEqual({ due_date: dateOnlyDue('2026-11-30'), repeat_after: 0, repeat_mode: 1 })
    expect(apply('Expenses every week').pattern).toBeNull()
    expect(apply('Expenses report')).not.toHaveProperty('pattern')
  })

  it('keeps an explicit time on "starts [date] [time]"', () => {
    const task = { title: 'Write report', start_date: '', end_date: '' }
    const parsed = parse('Write report starts monday 9am', PRO_CONFIG, NOW, [], PEOPLE)

    const result = applyTitleEditShortcuts({ task, parsed, projects: PROJECTS, pro: true })!

    expect(result.title).toBe('Write report')
    expect(result.changes.start_date).toBe(new Date(2026, 10, 16, 9, 0, 0, 0).toISOString())
  })

  it('does not overwrite an existing time block with a lone start date (decision 17)', () => {
    const blockStart = new Date(2026, 10, 14, 15, 0, 0, 0).toISOString()
    const blockEnd = new Date(2026, 10, 14, 15, 30, 0, 0).toISOString()
    const task = { title: 'Write report', start_date: blockStart, end_date: blockEnd }
    const parsed = parse('Write report starts monday', PRO_CONFIG, NOW, [], PEOPLE)

    const result = applyTitleEditShortcuts({ task, parsed, projects: PROJECTS, pro: true })!

    expect(result.changes.start_date).toBeUndefined()
  })

  it('lets a time block parsed in the same edit win over a start date', () => {
    const task = { title: 'Write report', start_date: '', end_date: '' }
    const parsed = parse('Write report starts monday tomorrow at 3pm for 30m', PRO_CONFIG, NOW, [], PEOPLE)

    const result = applyTitleEditShortcuts({ task, parsed, projects: PROJECTS, pro: true })!

    expect(result.changes.start_date).toBe(new Date(2026, 10, 13, 15, 0, 0, 0).toISOString())
    expect(result.changes.end_date).toBe(new Date(2026, 10, 13, 15, 30, 0, 0).toISOString())
    expect(result.changes.due_date).toBe(dateOnlyDue('2026-11-13'))
  })

  it('applies !flag and returns a known person label id with Pro on', () => {
    const task = { title: 'old', start_date: '', end_date: '' }
    const parsed = parse('Jan: send the plan starts monday !flag ~45m', PRO_CONFIG, NOW, [], PEOPLE)

    const result = applyTitleEditShortcuts({ task, parsed, projects: PROJECTS, pro: true })!

    expect(result.title).toBe('send the plan')
    expect(result.changes).toEqual({
      title: 'send the plan',
      start_date: new Date(2026, 10, 16, 0, 0, 0, 0).toISOString(),
      is_favorite: true,
    })
    expect(result.personLabelId).toBe(31)
    expect(parsed.estimate).toBe(45)
  })

  it('keeps unknown $Name and req: in the title when editing an existing task', () => {
    const task = { title: 'old', start_date: '', end_date: '' }
    const parsed = parse('req: follow up with $Lalith', PRO_CONFIG, NOW, [], PEOPLE)

    const result = applyTitleEditShortcuts({ task, parsed, projects: PROJECTS, pro: true })!

    expect(result.title).toBe('req: follow up with $Lalith')
    expect(result.personLabelId).toBeNull()
    expect(parsed.request).toBe(false)
    expect(parsed.person).toBeNull()
  })

  it('does not apply Pro fields when Pro is off', () => {
    const task = { title: 'old', start_date: '', end_date: '' }
    const parsed = parse('Jan: send the plan starts monday !flag', { enabled: true, syntaxMode: 'todoist' }, NOW, [], PEOPLE)

    const result = applyTitleEditShortcuts({ task, parsed, projects: PROJECTS, pro: false })!

    // With Pro off, "monday" is a normal due date while "Jan:", "starts" and "!flag" stay in the title.
    expect(result.title).toBe('Jan: send the plan starts !flag')
    expect(result.changes.due_date).toBe(dateOnlyDue('2026-11-16'))
    expect(result.changes.start_date).toBeUndefined()
    expect(result.changes.is_favorite).toBeUndefined()
    expect(result.personLabelId).toBeNull()
  })

  it('returns null when only tokens were typed so an existing title is never blanked', () => {
    const task = { title: 'Keep me', start_date: '', end_date: '' }
    const parsed = parse('starts monday !flag', PRO_CONFIG, NOW, [], PEOPLE)

    expect(applyTitleEditShortcuts({ task, parsed, projects: PROJECTS, pro: true })).toBeNull()
  })

  it('applies standard due date, priority, recurrence, project and labels', () => {
    const task = { title: 'Original', start_date: '', end_date: '' }
    const parsed = parse('Updated tomorrow #Work @focus p1 every 2 weeks', PRO_CONFIG, NOW, [], PEOPLE)

    const result = applyTitleEditShortcuts({ task, parsed, projects: PROJECTS, pro: true })!

    expect(result.title).toBe('Updated')
    expect(result.changes).toEqual({
      title: 'Updated',
      due_date: dateOnlyDue('2026-11-13'),
      priority: 4,
      project_id: 20,
      repeat_after: 1_209_600,
      repeat_mode: 0,
    })
    expect(result.labelNames).toEqual(['focus'])
  })
})
