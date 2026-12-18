import { describe, expect, it } from 'vitest'
import { ASK_STARTERS, PRO_AI } from '../../../../shared/ai/contract'
import { englishT } from '../../../../shared/i18n'
import { PRO_STARTER_KEYS, STARTER_KEYS, proStarters, starterKind, startersFor } from '../starters'

// docs/ai-assistant-v1.md section 5.7: the starters by the kind of list Ask was opened from.
describe('Ask starters', () => {
  it('picks the kind from the list on screen', () => {
    expect(starterKind('/today', 1)).toBe('today')
    expect(starterKind('/upcoming', 1)).toBe('upcoming')
    expect(starterKind('/inbox', 1)).toBe('inbox')
    expect(starterKind('/', 1)).toBe('inbox')
    expect(starterKind('/project/1', 1)).toBe('inbox')
    expect(starterKind('/project/7', 1)).toBe('project')
    expect(starterKind('/anytime', 1)).toBe('other')
    expect(starterKind('/list/abc', 1)).toBe('other')
  })

  it('gives the fixture text as written', () => {
    expect(startersFor('/today', 1)).toEqual(ASK_STARTERS.today)
  })
})

// Contract section 28 and assistant contract 5.7: a starter is shown from the catalog, and the
// catalog's English is the fixture's text.
describe('the starters in the catalog', () => {
  it('say in English what the fixture says, kind by kind and in its order', () => {
    expect(Object.keys(STARTER_KEYS).sort()).toEqual(Object.keys(ASK_STARTERS).sort())
    for (const kind of Object.keys(ASK_STARTERS) as Array<keyof typeof ASK_STARTERS>) {
      expect(STARTER_KEYS[kind].map((key) => englishT(key))).toEqual(ASK_STARTERS[kind])
    }
  })

  it("say Pro's starters as the fixture does", () => {
    expect(PRO_STARTER_KEYS.map((key) => englishT(key))).toEqual(PRO_AI.starters)
    expect(proStarters()).toEqual(PRO_AI.starters)
  })
})
