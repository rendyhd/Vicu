import { describe, expect, it } from 'vitest'
import fixture from '../../../../../test-fixtures/cross-app-semantics-v1.json'
import { patternText, type PersonCounts } from '../../../../shared/pro/people'
import { personPatternWords } from '../people-words'

// Contract section 28: the catalog's English for a person's pattern is the rule's own English.

describe("a person's pattern in English equals the rule", () => {
  const counts = (part: Partial<PersonCounts>): PersonCounts =>
    ({ delivered: 0, late: 0, dropped: 0, takenOver: 0, renegotiated: 0, missed: 0, openTheirs: 0, openMine: 0, ...part })

  it('the vectors', () => {
    const texts = (fixture as unknown as { pro: { personPattern: { texts: Array<{ counts: Partial<PersonCounts>; text: string }> } } }).pro.personPattern.texts
    for (const vector of texts) expect(personPatternWords(counts(vector.counts))).toBe(vector.text)
  })

  it('every shape', () => {
    const some = [0, 1, 2, 5]
    for (const delivered of some) for (const late of [0, 1, 3]) for (const dropped of [0, 2]) for (const takenOver of [0, 1]) {
      for (const renegotiated of some) for (const missed of some) {
        const c = counts({ delivered, late, dropped, takenOver, renegotiated, missed })
        expect(personPatternWords(c)).toBe(patternText(c))
      }
    }
  })
})
