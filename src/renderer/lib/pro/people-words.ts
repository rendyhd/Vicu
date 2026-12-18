import { t } from '../../../shared/i18n'
import type { PersonCounts } from '../../../shared/pro/people'
import { commaList } from '../rule-words'

// A person's 90-day pattern (contract 21.8) in the language shown (semantics 28). The rule keeps
// the English the vectors pin; `people-words.test.ts` keeps the catalog's English equal to it.

/** "once", "twice" or "3 times", inside the sentence that names both counts. */
function times(count: number): string {
  return count === 2 ? t('pro.personView.pattern.timesTwice') : t('pro.personView.pattern.times', { count })
}

/**
 * The pattern in plain words. First sentence: what was kept, with late, dropped and taken over;
 * second: new dates asked for and dates missed, when there are any.
 */
export function personPatternWords(counts: PersonCounts): string {
  const closed = counts.delivered + counts.late + counts.dropped + counts.takenOver
  const sentences: string[] = []
  if (closed === 0) {
    sentences.push(t('pro.personView.pattern.none'))
  } else {
    const rest: string[] = []
    if (counts.late) rest.push(t('pro.personView.pattern.late', { count: counts.late }))
    if (counts.dropped) rest.push(t('pro.personView.pattern.dropped', { count: counts.dropped }))
    if (counts.takenOver) rest.push(t('pro.personView.pattern.doneByYou', { count: counts.takenOver }))
    const numbers = { kept: counts.delivered, closed }
    sentences.push(rest.length ? t('pro.personView.pattern.keptWith', { ...numbers, rest: commaList(rest) }) : t('pro.personView.pattern.kept', numbers))
  }
  const asked = counts.renegotiated
  const missed = counts.missed
  if (asked && missed) {
    sentences.push(t('pro.personView.pattern.askedAndMissed', { asked: times(asked), missed: times(missed) }))
  } else if (asked) {
    sentences.push(asked === 2 ? t('pro.personView.pattern.askedOnlyTwice') : t('pro.personView.pattern.askedOnly', { count: asked }))
  } else if (missed) {
    sentences.push(missed === 2 ? t('pro.personView.pattern.missedOnlyTwice') : t('pro.personView.pattern.missedOnly', { count: missed }))
  }
  return sentences.join(' ')
}
