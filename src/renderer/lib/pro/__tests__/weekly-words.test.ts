import { describe, expect, it } from 'vitest'
import fixture from '../../../../../test-fixtures/cross-app-semantics-v1.json'
import { PRO_WEEKLY_STEP_TITLES, mirrorText, type ProWeeklyStepId, type WeeklyMirror } from '../../../../shared/pro/weekly'
import { READINESS_ITEMS, READINESS_LABELS } from '../../../../shared/pro/portfolio'
import { mirrorWords, proWeeklyStepTitle, readinessLabel } from '../weekly-words'

// Contract section 28: the catalog's English is the English the Pro rules hold and the vectors pin.

describe("Pro's weekly review and readiness in English equal the rules", () => {
  it('the step titles', () => {
    for (const id of Object.keys(PRO_WEEKLY_STEP_TITLES) as ProWeeklyStepId[]) expect(proWeeklyStepTitle(id)).toBe(PRO_WEEKLY_STEP_TITLES[id])
  })

  it('the mirror of the vector', () => {
    const weekly = (fixture as unknown as { pro: { weeklyPro: { mirror: WeeklyMirror; mirrorText: string } } }).pro.weeklyPro
    expect(mirrorWords(weekly.mirror)).toBe(weekly.mirrorText)
  })

  it('the mirror for every count', () => {
    for (const rescues of [0, 1, 2, 7]) {
      for (const focusDays of [0, 1, 5]) {
        for (const youHold of [0, 1, 12]) {
          for (const othersHold of [0, 1, 3]) {
            for (const unconfirmed of [0, 1, 4]) {
              // Seven days in a row hold five workdays (weeklyMirror never gives another number).
              const mirror: WeeklyMirror = { rescues, focusDays, workdays: 5, youHold, othersHold, unconfirmed }
              expect(mirrorWords(mirror)).toBe(mirrorText(mirror))
            }
          }
        }
      }
    }
  })

  it('the readiness items', () => {
    for (const item of READINESS_ITEMS) expect(readinessLabel(item)).toBe(READINESS_LABELS[item])
  })
})
