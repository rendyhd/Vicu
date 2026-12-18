import { currentLanguage, t, type TranslationKey } from '../../shared/i18n'
import { namesOf, type CollabUser } from '../../shared/collaboration'
import type { EventRepeat } from '../../shared/plan-events'
import type { TrendSummaryParts } from '../../shared/routine-trend'
import type { StalenessPill } from '../../shared/review-metadata'
import type { DayChoiceId, MoveStepId } from '../../shared/when-choices'
import { MOVE_STEPS } from '../../shared/when-choices'
import type { LocationTrigger } from '../../shared/synced-prefs'

// Text the shared rules write, in the language shown (contract section 28). The rules of
// src/shared give the parts and keep the contract's English, which the vectors pin; these write the
// sentence from the catalog where it is shown. `rule-words.test.ts` keeps the English catalog equal
// to the rules. Call them while rendering, never at module scope.

const isEnglish = (language: string): boolean => language.toLowerCase().split('-')[0] === 'en'

/** A language tag Intl takes; the pseudo-language and anything it refuses read as English. */
function intlLanguage(): string {
  const language = currentLanguage()
  try {
    return Intl.getCanonicalLocales(language)[0] ?? 'en'
  } catch {
    return 'en'
  }
}

// --- Lists of names ------------------------------------------------------------------------------

/** "Maya, Sam and you": the language's own list; English without the comma before "and". */
export function andList(names: readonly string[]): string {
  const language = intlLanguage()
  return new Intl.ListFormat(isEnglish(language) ? 'en-GB' : language, { style: 'long', type: 'conjunction' }).format(names)
}

/** "You, Maya": the names with the language's separator, no "and". */
export function commaList(names: readonly string[]): string {
  const language = intlLanguage()
  if (isEnglish(language)) return names.join(', ')
  return new Intl.ListFormat(language, { style: 'short', type: 'unit' }).format(names)
}

// --- Words inside a sentence: weekdays, days of the month, a day of the year ----------------------

/** The name of a weekday (0 Sunday to 6 Saturday) in the language shown. */
function weekdayWord(day: number): string {
  // 4 October 2026 is a Sunday.
  return new Intl.DateTimeFormat(intlLanguage(), { weekday: 'long' }).format(new Date(2026, 9, 4 + day, 12))
}

/** "15th" in English, the plain number in every other language (contract 28.1). */
function dayOfMonthWord(day: number): string {
  if (!isEnglish(intlLanguage())) return String(day)
  const tens = day % 100
  if (tens >= 11 && tens <= 13) return `${day}th`
  return `${day}${['th', 'st', 'nd', 'rd'][day % 10] ?? 'th'}`
}

/** "October 6": the month and the day; English in the contract's order. */
function monthDayWord(month: number, date: number): string {
  const language = intlLanguage()
  return new Intl.DateTimeFormat(isEnglish(language) ? 'en-US' : language, { month: 'long', day: 'numeric' }).format(new Date(2028, month - 1, date, 12))
}

// --- An Event's repeat (section 20) ---------------------------------------------------------------

const NTH_WEEKDAY: Record<string, TranslationKey> = {
  '1': 'task.recurrence.onFirst',
  '2': 'task.recurrence.onSecond',
  '3': 'task.recurrence.onThird',
  '4': 'task.recurrence.onFourth',
  '-1': 'task.recurrence.onLast',
}

/** How an Event's repeat reads: "Every weekday", "Every 2 weeks on Monday", "Monthly on the 15th". */
export function eventRepeatText(repeat: EventRepeat): string {
  switch (repeat.kind) {
    case 'none':
      return t('planner.eventRepeat.none')
    case 'daily':
      return t('planner.eventRepeat.days', { count: repeat.every })
    case 'weekly': {
      if (repeat.every === 1 && repeat.days.join() === '1,2,3,4,5') return t('planner.eventRepeat.weekdays')
      // Named Monday first, the way the weeks count.
      const days = [...repeat.days].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)).map(weekdayWord).join(', ')
      return t('planner.eventRepeat.weeksOn', { count: repeat.every, days })
    }
    case 'monthly-date':
      return t('planner.eventRepeat.monthsOn', { count: repeat.every, day: t('task.recurrence.onDate', { day: dayOfMonthWord(repeat.date) }) })
    case 'monthly-weekday':
      return t('planner.eventRepeat.monthsOn', { count: repeat.every, day: t(NTH_WEEKDAY[String(repeat.week)], { weekday: weekdayWord(repeat.weekday) }) })
    case 'yearly':
      return t('planner.eventRepeat.years', { count: repeat.every })
  }
}

/** A repeat choice offered for an Event that starts on `day`: its repeat, the year's with its day ("Every year on October 6"). */
export function eventRepeatChoiceLabel(choice: { repeat: EventRepeat }, day: string): string {
  if (choice.repeat.kind !== 'yearly') return eventRepeatText(choice.repeat)
  const [, month, date] = day.split('-').map(Number)
  return t('planner.eventRepeat.yearOn', { date: monthDayWord(month, date) })
}

// --- Routines -------------------------------------------------------------------------------------

/** A routine's history line (6.11): "3 in a row · 12 of 13 in the last 30 days". */
export function trendSummary(parts: TrendSummaryParts): string {
  if (parts.kind === 'noHistory') return t('routines.trend.noHistory')
  if (parts.kind === 'done') {
    return parts.done === 0
      ? t('routines.trend.notDone', { days: parts.days })
      : t('routines.trend.done', { count: parts.done, days: parts.days })
  }
  const window = t('routines.trend.ofExpected', { done: parts.done, expected: parts.expected, days: parts.days })
  return parts.run >= 2 ? `${t('routines.trend.inARow', { count: parts.run })} · ${window}` : window
}

/** The line that folds the routines on Today (6.10): "Show 3 more" or "2 later today". */
export function todayRoutinesLine(line: { kind: 'more' | 'later'; count: number } | null): string | null {
  if (line === null) return null
  return line.kind === 'more' ? t('routines.todayLine.showMore', { count: line.count }) : t('routines.todayLine.laterToday', { count: line.count })
}

// --- Project review -------------------------------------------------------------------------------

/** The pill of the Review tree: "Not reviewed yet", "Due", "12d ago". */
export function stalenessPillText(pill: Pick<StalenessPill, 'kind' | 'days'>): string {
  if (pill.kind === 'never') return t('review.pill.never')
  return pill.kind === 'due' ? t('review.pill.due') : t('review.pill.daysAgo', { count: pill.days })
}

// --- Collaboration (section 9) --------------------------------------------------------------------

/** "You, Maya": the names, you first as "You". */
export function nameListText(people: readonly CollabUser[], me: number | null | undefined): string {
  return commaList(namesOf(people, me, t('collab.you')))
}

/** "Visible to you, Maya and Sam"; empty when there is nobody. */
export function visibleToWords(people: readonly CollabUser[], me: number | null | undefined): string {
  const names = namesOf(people, me, t('collab.youInSentence'))
  return names.length === 0 ? '' : t('collab.visibleTo', { names: andList(names) })
}

/** The spoken name of a row's avatars: "Assigned to you, Maya"; empty when nobody is assigned. */
export function assignedWords(people: readonly CollabUser[], me: number | null | undefined): string {
  const names = namesOf(people, me, t('collab.youInSentence'))
  return names.length === 0 ? '' : t('collab.assignedTo', { names: commaList(names) })
}

/** The spoken name of the Assign chip: "Assigned: You, Maya", or "Assign" when nobody is assigned. */
export function assignChipWords(people: readonly CollabUser[], me: number | null | undefined): string {
  return people.length === 0 ? t('task.card.assign') : t('collab.assignedChip', { names: nameListText(people, me) })
}

/** "1 comment", "4 comments", "2 comments, new". */
export function commentCountWords(count: number, unread: boolean): string {
  return unread ? t('collab.commentsNew', { count }) : t('collab.comments', { count })
}

// --- Reminders and priority -----------------------------------------------------------------------

/** "Arrive: Home" or "Leave: Work" (11.7). */
export function locationReminderWords(trigger: LocationTrigger, placeName: string): string {
  return trigger === 'arrive' ? t('task.reminder.arriveAt', { place: placeName }) : t('task.reminder.leaveAt', { place: placeName })
}

const PRIORITY_NAME_KEYS: Record<number, TranslationKey> = {
  1: 'task.priorityNames.low',
  2: 'task.priorityNames.medium',
  3: 'task.priorityNames.high',
  4: 'task.priorityNames.urgent',
  5: 'task.priorityNames.doNow',
}

const PRIORITY_SHORT_KEYS: Record<number, TranslationKey> = {
  1: 'task.priority.low',
  2: 'task.priority.medium',
  3: 'task.priority.high',
  4: 'task.priority.urgent',
  5: 'task.priority.doNow',
}

/** The spoken name of a priority mark: "High priority"; empty for a priority that shows nothing. */
export function priorityName(priority: number | null | undefined): string {
  const key = typeof priority === 'number' ? PRIORITY_NAME_KEYS[priority] : undefined
  return key ? t(key) : ''
}

/** The short name of a priority: "High", "Do now"; empty for a priority that shows nothing. */
export function priorityShortName(priority: number | null | undefined): string {
  const key = typeof priority === 'number' ? PRIORITY_SHORT_KEYS[priority] : undefined
  return key ? t(key) : ''
}

// --- When choices (section 23) --------------------------------------------------------------------

/** The name of a day choice: "This evening", "In 2 days". */
export function dayChoiceName(id: DayChoiceId): string {
  switch (id) {
    case 'today': return t('when.today')
    case 'this_evening': return t('when.thisEvening')
    case 'tomorrow': return t('when.tomorrow')
    case 'tomorrow_morning': return t('when.tomorrowMorning')
    case 'this_weekend': return t('when.thisWeekend')
    case 'next_week': return t('when.nextWeek')
    case 'in_2_days': return t('when.inDays', { count: 2 })
    case 'in_3_days': return t('when.inDays', { count: 3 })
    case 'next_month': return t('when.nextMonth')
  }
}

/** The name of a Move by step: "+1 day", "+2 weeks", "+1 month". */
export function moveStepName(id: MoveStepId): string {
  const step = MOVE_STEPS.find((s) => s.id === id)
  if (!step) return id
  if (step.months > 0) return t('when.move.months', { count: step.months })
  return step.days % 7 === 0 ? t('when.move.weeks', { count: step.days / 7 }) : t('when.move.days', { count: step.days })
}
