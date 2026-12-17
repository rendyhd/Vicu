import type { TranslateFn } from './recurrence'
import { isWorkingWeek, mondayFirst, type RepeatPattern } from '../../shared/repeat-pattern'
import type { TranslationKey } from '../../shared/i18n'

// A repeat pattern in words (docs/cross-app-semantics-v1.md section 27.5), from the catalog: the
// sentence of the picker's summary and the short name on a chip.

/** The name of a weekday (0 Sunday to 6 Saturday) in the date locale. */
export function weekdayName(day: number, locale: string, width: 'long' | 'short' = 'long'): string {
  // 4 October 2026 is a Sunday.
  return new Intl.DateTimeFormat(locale, { weekday: width }).format(new Date(2026, 9, 4 + day, 12))
}

/** "15th" in English, "15" elsewhere. */
export function ordinalDay(day: number, locale = 'en-US'): string {
  if (!locale.toLowerCase().startsWith('en')) return String(day)
  const mod100 = day % 100
  if (mod100 >= 11 && mod100 <= 13) return `${day}th`
  return `${day}${['th', 'st', 'nd', 'rd'][day % 10] ?? 'th'}`
}

const NTH_IN_SENTENCE: Record<string, TranslationKey> = {
  '1': 'task.recurrence.onFirst',
  '2': 'task.recurrence.onSecond',
  '3': 'task.recurrence.onThird',
  '4': 'task.recurrence.onFourth',
  '-1': 'task.recurrence.onLast',
}

const NTH_CHIP: Record<string, TranslationKey> = {
  '1': 'task.recurrence.chipFirst',
  '2': 'task.recurrence.chipSecond',
  '3': 'task.recurrence.chipThird',
  '4': 'task.recurrence.chipFourth',
  '-1': 'task.recurrence.chipLast',
}

/** The days of a weekly pattern: "Monday and Thursday", "Mon, Wed and Fri", "weekdays". */
function daysInSentence(days: readonly number[], t: TranslateFn, locale: string): string {
  if (isWorkingWeek(days)) return t('task.recurrence.onWeekdays')
  const names = mondayFirst(days).map((day) => weekdayName(day, locale, days.length > 2 ? 'short' : 'long'))
  const last = names.pop() ?? ''
  return names.length > 0 ? t('task.recurrence.andDays', { first: names.join(', '), last }) : last
}

/** When the pattern repeats, as part of a sentence: "every 2 months on the last working day". */
export function patternSentence(pattern: RepeatPattern, t: TranslateFn, locale: string): string {
  const { every } = pattern
  if (pattern.kind === 'weekly') {
    if (every === 1 && isWorkingWeek(pattern.days)) return t('task.recurrence.summaryEveryWeekday')
    const weekday = daysInSentence(pattern.days, t, locale)
    return every === 1
      ? t('task.recurrence.summaryEveryWeekOn', { weekday })
      : t('task.recurrence.summaryEveryWeeksOn', { count: every, weekday })
  }
  let day: string
  if (pattern.kind === 'monthly-working') {
    day = t(pattern.day === 1 ? 'task.recurrence.onFirstWorking' : 'task.recurrence.onLastWorking')
  } else if (pattern.kind === 'monthly-weekday') {
    day = t(NTH_IN_SENTENCE[pattern.week], { weekday: weekdayName(pattern.weekday, locale) })
  } else {
    day = pattern.date === -1 ? t('task.recurrence.onLastDay') : t('task.recurrence.onDate', { day: ordinalDay(pattern.date, locale) })
  }
  return every === 1 ? t('task.recurrence.summaryEveryMonthThe', { day }) : t('task.recurrence.summaryEveryMonthsThe', { count: every, day })
}

/** The short name on a chip: "Weekdays", "Mon, Thu", "First Monday", "Monthly"; the sentence for a longer interval. */
export function patternLabel(pattern: RepeatPattern, t: TranslateFn, locale: string): string {
  if (pattern.every > 1) {
    const sentence = patternSentence(pattern, t, locale)
    return sentence.charAt(0).toLocaleUpperCase(locale) + sentence.slice(1)
  }
  switch (pattern.kind) {
    case 'weekly':
      return isWorkingWeek(pattern.days)
        ? t('task.recurrence.weekdays')
        : mondayFirst(pattern.days).map((day) => weekdayName(day, locale, 'short')).join(', ')
    case 'monthly-date':
      return t(pattern.date === -1 ? 'task.recurrence.chipLastDay' : 'task.recurrence.monthly')
    case 'monthly-weekday':
      return t(NTH_CHIP[pattern.week], { weekday: weekdayName(pattern.weekday, locale) })
    case 'monthly-working':
      return t(pattern.day === 1 ? 'task.recurrence.firstWorkingDay' : 'task.recurrence.lastWorkingDay')
  }
}
