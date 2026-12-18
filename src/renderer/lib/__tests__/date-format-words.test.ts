import { describe, expect, it } from 'vitest'
import fixture from '../../../../test-fixtures/cross-app-semantics-v1.json'
import { englishT } from '../../../shared/i18n'
import { ENGLISH_DATE_WORDS, formatDateDisplay, midSentence } from '../../../shared/date-display'
import { getDateFormat } from '../date-format'

// Contract sections 8.2 and 28: the relative day words are the app's strings, shown from the
// catalog; the catalog's English is the fixture's `dateDisplay.words`.
describe('the date words in the catalog', () => {
  const words = (fixture as unknown as { dateDisplay: { words: { today: string; yesterday: string; tomorrow: string; daysAgo: string } } }).dateDisplay.words

  it('say in English what the contract pins', () => {
    expect(englishT('dates.today')).toBe(words.today)
    expect(englishT('dates.yesterday')).toBe(words.yesterday)
    expect(englishT('dates.tomorrow')).toBe(words.tomorrow)
    for (const n of [2, 3, 6]) {
      expect(englishT('dates.daysAgo', { count: n })).toBe(words.daysAgo.replace('{n}', String(n)))
      expect(englishT('dates.daysAgo', { count: n })).toBe(ENGLISH_DATE_WORDS.daysAgo(n))
    }
  })

  it('travel with the format every window uses', () => {
    const fmt = getDateFormat()
    const now = new Date(2026, 10, 4, 12)
    const day = (offset: number) => new Date(2026, 10, 4 + offset, 23, 59, 59)
    expect(formatDateDisplay('row', day(0), now, true, fmt)).toBe('Today')
    expect(formatDateDisplay('row', day(1), now, true, fmt)).toBe('Tomorrow')
    expect(formatDateDisplay('row', day(-1), now, true, fmt)).toBe('Yesterday')
    expect(formatDateDisplay('row', day(-3), now, true, fmt)).toBe('3 days ago')
  })

  it('are the words a phrase in the middle of a sentence is matched by', () => {
    const fmt = { locale: 'de-DE', hour12: false, words: { today: 'Heute', yesterday: 'Gestern', tomorrow: 'Morgen', daysAgo: (n: number) => `vor ${n} Tagen` } }
    const now = new Date(2026, 10, 4, 12)
    const tomorrow = new Date(2026, 10, 5, 23, 59, 59)
    expect(formatDateDisplay('header.day', tomorrow, now, true, fmt)).toBe('Morgen')
    expect(midSentence('Morgen', fmt)).toBe('morgen')
    expect(midSentence('Tomorrow', fmt)).toBe('Tomorrow')
    expect(midSentence('Tomorrow')).toBe('tomorrow')
    expect(formatDateDisplay('row', new Date(2026, 10, 1, 23, 59, 59), now, true, fmt)).toBe('vor 3 Tagen')
  })
})
