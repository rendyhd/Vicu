import { describe, expect, it } from 'vitest'
import { ago, healthLine, WEEKLY_STEP_TITLES, type AgendaItem, type ProjectHealth, type WeeklyStepId } from '../../../../shared/guided'
import { addedText, agendaDetail, agendaTitle, agoText, healthText, weeklyStepTitle } from '../words'

// Contract section 28: the words a reader sees come from the catalog, and the English catalog
// must say what the rules say (which the `guided` vectors pin).

describe('guided words in English equal the rules', () => {
  it('how long ago, for every unit and its edges', () => {
    for (let days = -1; days <= 2200; days++) expect(agoText(days)).toBe(ago(days))
  })

  it('a card says when the task was added', () => {
    expect(addedText(21)).toBe('Added 3 weeks ago')
    expect(addedText(0)).toBe('Added today')
  })

  it('the health line, for every mix of its parts', () => {
    const base: ProjectHealth = { open: 0, untouched: 0, overdue: 0, scheduled: false, lastDoneDays: null, untouchedIds: [], firstOpen: null }
    for (const open of [0, 1, 4]) {
      for (const untouched of [0, 1, 3]) {
        for (const overdue of [0, 1, 2]) {
          for (const scheduled of [false, true]) {
            for (const lastDoneDays of [null, 0, 1, 5, 21, 90, 800]) {
              const health = { ...base, open, untouched, overdue, scheduled, lastDoneDays }
              expect(healthText(health)).toBe(healthLine(health))
            }
          }
        }
      }
    }
  })

  it('the weekly review step titles', () => {
    for (const id of Object.keys(WEEKLY_STEP_TITLES) as WeeklyStepId[]) expect(weeklyStepTitle(id)).toBe(WEEKLY_STEP_TITLES[id])
  })

  it("the titles and details of Ask's agenda", () => {
    const items: AgendaItem[] = [
      { id: 'inbox', title: 'Sort the Inbox', count: 5, detail: '2 waiting over a week', waiting: 2 },
      { id: 'inbox', title: 'Sort the Inbox', count: 5, detail: '1 waiting over a week', waiting: 1 },
      { id: 'inbox', title: 'Sort the Inbox', count: 5, detail: null, waiting: 0 },
      { id: 'overdue', title: 'Sort out overdue', count: 3, detail: null },
      { id: 'review', title: 'Review projects', count: 1, detail: null },
      { id: 'weekly', title: 'Weekly review', count: null, detail: 'Not done yet', lastDoneDays: null },
      { id: 'weekly', title: 'Weekly review', count: null, detail: 'Last done 9 days ago', lastDoneDays: 9 },
      { id: 'weekly', title: 'Weekly review', count: null, detail: 'Last done 3 weeks ago', lastDoneDays: 21 },
    ]
    for (const item of items) {
      expect(agendaTitle(item.id)).toBe(item.title)
      expect(agendaDetail(item)).toBe(item.detail)
    }
  })
})
