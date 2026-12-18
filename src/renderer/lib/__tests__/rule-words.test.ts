import { describe, expect, it } from 'vitest'
import fixture from '../../../../test-fixtures/cross-app-semantics-v1.json'
import archiveFixture from '../../../../test-fixtures/routine-archive-v1.json'
import { readRepeat, repeatChoices, repeatText, type EventRepeat } from '../../../shared/plan-events'
import { trendSummaryText, type TrendSummaryParts } from '../../../shared/routine-trend'
import { formatStalenessPill } from '../../../shared/review-metadata'
import { assignChipLabel, assignedLabel, commentCountLabel, nameList, visibleToText, type CollabUser } from '../../../shared/collaboration'
import { locationReminderLabel } from '../../../shared/synced-prefs'
import { priorityMark } from '../../../shared/priority-mark-svg'
import { DAY_CHOICES, MOVE_STEPS } from '../../../shared/when-choices'
import {
  assignChipWords,
  assignedWords,
  commentCountWords,
  dayChoiceName,
  eventRepeatChoiceLabel,
  eventRepeatText,
  locationReminderWords,
  moveStepName,
  nameListText,
  priorityName,
  priorityShortName,
  stalenessPillText,
  todayRoutinesLine,
  trendSummary,
  visibleToWords,
} from '../rule-words'

// Contract section 28: text a rule writes is shown from the catalog, and the catalog's English is
// the rule's own English, which the vectors pin. These write the vectors' cases from the catalog.

const f = fixture as unknown as {
  planEvents: {
    text: Array<{ repeat: unknown; text: string }>
    choices: Array<{ day: string; expect: Array<{ label: string; repeat: unknown }> }>
  }
  collaboration: {
    names: Array<{ name: string; me: number; people: CollabUser[]; expect: { list: string; visibleTo: string; assigned: string; chip: string } }>
    countLabel: Array<{ count: number; unread: boolean; expect: string }>
  }
  todayRoutines: { cases: Array<{ name: string; line?: { text: string } | null }> }
}

describe('an Event repeat in English equals the rule', () => {
  for (const vector of f.planEvents.text) {
    it(vector.text, () => {
      const repeat = readRepeat(vector.repeat) as EventRepeat
      expect(eventRepeatText(repeat)).toBe(vector.text)
      expect(eventRepeatText(repeat)).toBe(repeatText(repeat))
    })
  }

  for (const vector of f.planEvents.choices) {
    it(`the choices for ${vector.day}`, () => {
      const choices = repeatChoices(vector.day)
      expect(choices.map((choice) => eventRepeatChoiceLabel(choice, vector.day))).toEqual(vector.expect.map((e) => e.label))
    })
  }

  it('every day of the month, and longer intervals', () => {
    for (let date = 1; date <= 31; date++) {
      for (const every of [1, 2, 6]) {
        const repeat: EventRepeat = { kind: 'monthly-date', every, date }
        expect(eventRepeatText(repeat)).toBe(repeatText(repeat))
      }
    }
    for (const every of [1, 2, 5]) {
      for (const days of [[1], [1, 4], [0, 6], [1, 2, 3, 4, 5], [5, 1, 3]] as const) {
        const repeat = { kind: 'weekly', every, days: [...days] } as EventRepeat
        expect(eventRepeatText(repeat)).toBe(repeatText(repeat))
      }
      for (const week of [1, 2, 3, 4, -1] as const) {
        for (const weekday of [0, 1, 6] as const) {
          const repeat = { kind: 'monthly-weekday', every, week, weekday } as EventRepeat
          expect(eventRepeatText(repeat)).toBe(repeatText(repeat))
        }
      }
      expect(eventRepeatText({ kind: 'yearly', every })).toBe(repeatText({ kind: 'yearly', every }))
      expect(eventRepeatText({ kind: 'daily', every })).toBe(repeatText({ kind: 'daily', every }))
    }
  })
})

describe("a routine's lines in English equal the rules", () => {
  it('the history line, for every shape', () => {
    const cases: TrendSummaryParts[] = [{ kind: 'noHistory' }]
    for (const done of [0, 1, 2, 9]) cases.push({ kind: 'done', done, days: 30 })
    for (const run of [0, 1, 2, 14]) {
      for (const [done, expected] of [[0, 4], [1, 1], [12, 13], [30, 30]]) cases.push({ kind: 'window', run, done, expected, days: 30 })
    }
    for (const parts of cases) expect(trendSummary(parts)).toBe(trendSummaryText(parts))
  })

  it('the history lines of the vectors can all be written', () => {
    const summaries = (archiveFixture as unknown as { trend: { cases: Array<{ expect: { summary: string } }> } }).trend.cases.map((c) => c.expect.summary)
    const written = new Set<string>(['No history yet'])
    for (let done = 0; done <= 40; done++) {
      written.add(trendSummary({ kind: 'done', done, days: 30 }))
      for (let expected = 0; expected <= 40; expected++) {
        for (let run = 0; run <= 40; run++) written.add(trendSummary({ kind: 'window', run, done, expected, days: 30 }))
      }
    }
    for (const summary of summaries) expect(written.has(summary), summary).toBe(true)
  })

  it('the line that folds the routines on Today', () => {
    expect(todayRoutinesLine(null)).toBeNull()
    for (const count of [1, 2, 3, 11]) {
      expect(todayRoutinesLine({ kind: 'more', count })).toBe(`Show ${count} more`)
      expect(todayRoutinesLine({ kind: 'later', count })).toBe(`${count} later today`)
    }
    const pinned = f.todayRoutines.cases.map((c) => c.line?.text).filter((text): text is string => typeof text === 'string')
    expect(pinned.length).toBeGreaterThan(0)
    for (const text of pinned) expect(/^(Show \d+ more|\d+ later today)$/.test(text), text).toBe(true)
  })
})

describe('the review pill in English equals the rule', () => {
  const status = (state: 'never' | 'reviewed', isOverdue: boolean, days: number | null) =>
    ({ metadata: { state }, isOverdue, daysSinceReviewed: days }) as unknown as Parameters<typeof formatStalenessPill>[0]
  it('never, due and so many days ago', () => {
    for (const s of [status('never', false, null), status('never', true, null), status('reviewed', true, 40), status('reviewed', false, 0), status('reviewed', false, 1), status('reviewed', false, 12)]) {
      const pill = formatStalenessPill(s)
      expect(stalenessPillText(pill)).toBe(pill.text)
    }
  })
})

describe('the collaboration texts in English equal the rules', () => {
  for (const v of f.collaboration.names) {
    it(v.name, () => {
      expect(nameListText(v.people, v.me)).toBe(v.expect.list)
      expect(visibleToWords(v.people, v.me)).toBe(v.expect.visibleTo)
      expect(assignedWords(v.people, v.me)).toBe(v.expect.assigned)
      expect(assignChipWords(v.people, v.me)).toBe(v.expect.chip)
      expect(nameListText(v.people, v.me)).toBe(nameList(v.people, v.me))
      expect(visibleToWords(v.people, v.me)).toBe(visibleToText(v.people, v.me))
      expect(assignedWords(v.people, v.me)).toBe(assignedLabel(v.people, v.me))
      expect(assignChipWords(v.people, v.me)).toBe(assignChipLabel(v.people, v.me))
    })
  }

  it('nobody', () => {
    expect(visibleToWords([], 1)).toBe('')
    expect(assignedWords([], 1)).toBe('')
    expect(assignChipWords([], 1)).toBe(assignChipLabel([], 1))
  })

  for (const v of f.collaboration.countLabel) {
    it(`count ${v.count}${v.unread ? ' unread' : ''}`, () => {
      expect(commentCountWords(v.count, v.unread)).toBe(v.expect)
      expect(commentCountWords(v.count, v.unread)).toBe(commentCountLabel(v.count, v.unread))
    })
  }
})

describe('reminder, priority and When names in English equal the rules', () => {
  it('a location reminder', () => {
    expect(locationReminderWords('arrive', 'Home')).toBe(locationReminderLabel('arrive', 'Home'))
    expect(locationReminderWords('leave', 'Work')).toBe(locationReminderLabel('leave', 'Work'))
  })

  it('the priorities', () => {
    for (let priority = 0; priority <= 6; priority++) {
      const name = priorityMark(priority)?.name ?? ''
      expect(priorityName(priority)).toBe(name)
      expect(priorityShortName(priority)).toBe(name.replace(' priority', ''))
    }
    expect(priorityName(null)).toBe('')
  })

  it('the day choices and Move by steps', () => {
    for (const choice of DAY_CHOICES) expect(dayChoiceName(choice.id)).toBe(choice.label)
    for (const step of MOVE_STEPS) expect(moveStepName(step.id)).toBe(step.label)
  })
})
