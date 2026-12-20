import type { RepeatRule } from '../../shared/pro/prefs'
import { dateOnlyDue, isDateOnly, isNoDueDate, toLocalDate, type LocalDate } from '../../shared/due-dates'
import {
  LAST_WORKING_DAY_PATTERN,
  MAX_PATTERN_EVERY,
  WEEKDAYS_PATTERN,
  firstPatternDay,
  onLocalDay,
  patternDays,
  patternRepeat,
  samePattern,
  storedPattern,
  weekdayOf,
  type RepeatPattern,
} from '../../shared/repeat-pattern'
import { ordinalDay, patternLabel, patternSentence } from './pattern-words'
import { t as defaultT, type TranslationKey } from '../../shared/i18n'

export const RECURRENCE_DAY = 86_400
export const RECURRENCE_WEEK = 7 * RECURRENCE_DAY
export const RECURRENCE_YEAR = 365 * RECURRENCE_DAY

export { ordinalDay }

export type RecurrencePreset = 'daily' | 'weekly' | 'monthly' | 'yearly' | 'custom' | 'none'
/** The rows of the quick list, in its order (cross-app semantics 27.6). */
export const QUICK_PRESETS = ['daily', 'weekdays', 'weekly', 'monthly', 'lastWorking', 'yearly'] as const
export type QuickPreset = (typeof QUICK_PRESETS)[number]
export type MonthDayKind = 'date' | 'weekday' | 'working'
export type RecurrenceUnit = 'days' | 'weeks' | 'months' | 'years'
export type RecurrenceAnchor = 'due' | 'completion'
export type RecurrenceEndKind = 'never' | 'until' | 'count'

export interface RecurrenceValues {
  repeat_after: number
  repeat_mode: number
}

/** What a picker hands back: the plain repeat, the pattern beside it, and the due date when it moves. */
export interface RecurrenceChange extends RecurrenceValues {
  /** The set days to store (section 27), or null when the plain repeat says it all. */
  pattern: RepeatPattern | null
  /** The due date on the first of the set days, when the task's own is not one of them. */
  due_date?: string
}

export interface RecurrenceDraft {
  interval: number
  unit: RecurrenceUnit
  /** Kept while the set days rule "completion" out (see `draftAnchor`), so switching back restores it. */
  anchor: RecurrenceAnchor
  /** The weekdays of a week repeat, 0 Sunday to 6 Saturday; never empty. */
  days: number[]
  /** Which of the three ways a month repeat names its day, and the choice in each. */
  monthKind: MonthDayKind
  /** 1..31, or -1 for the last day. */
  monthDate: number
  /** 1..4, or -1 for the last one. */
  monthWeek: number
  monthWeekday: number
  /** 1 first, -1 last. */
  monthWorking: number
  ends: RecurrenceEndKind
  /** Local `YYYY-MM-DD`. */
  until: string
  /** 1..999 occurrences left, this one included. */
  count: number
  catchUp: boolean
}

export type TranslateFn = (key: TranslationKey, options?: Record<string, unknown>) => string

const presets: Record<Exclude<RecurrencePreset, 'custom' | 'none'>, RecurrenceValues> = {
  daily: { repeat_after: RECURRENCE_DAY, repeat_mode: 0 },
  weekly: { repeat_after: RECURRENCE_WEEK, repeat_mode: 0 },
  monthly: { repeat_after: 0, repeat_mode: 1 },
  yearly: { repeat_after: RECURRENCE_YEAR, repeat_mode: 0 },
}

export function getPresetValues(preset: Exclude<RecurrencePreset, 'custom' | 'none'>): RecurrenceValues {
  return presets[preset]
}

export function detectRecurrencePreset(repeatAfter: number, repeatMode: number): RecurrencePreset {
  if (repeatAfter === 0 && repeatMode === 0) return 'none'
  if (repeatMode === 1 && repeatAfter === 0) return 'monthly'
  if (repeatAfter === RECURRENCE_DAY && repeatMode === 0) return 'daily'
  if (repeatAfter === RECURRENCE_WEEK && repeatMode === 0) return 'weekly'
  if (repeatAfter === RECURRENCE_YEAR && repeatMode === 0) return 'yearly'
  return 'custom'
}

export function hasActiveProRepeatRule(rule: RepeatRule | null | undefined): boolean {
  if (!rule) return false
  return Boolean(rule.until || rule.count || rule.catch_up)
}

/**
 * Active preset for the picker menu: plain Daily/Weekly/Monthly/Yearly highlight their preset row,
 * while from-completion schedules, custom intervals, or any active Pro rule highlight `Custom…`.
 */
export function detectPickerPreset(
  repeatAfter: number,
  repeatMode: number,
  rule: RepeatRule | null | undefined = null,
  proOn = false,
  pattern: RepeatPattern | null = null,
): RecurrencePreset | QuickPreset {
  const base = detectRecurrencePreset(repeatAfter, repeatMode)
  if (base === 'none') return 'none'
  if (proOn && hasActiveProRepeatRule(rule)) return 'custom'
  if (!pattern) return base
  if (samePattern(pattern, WEEKDAYS_PATTERN)) return 'weekdays'
  if (samePattern(pattern, LAST_WORKING_DAY_PATTERN)) return 'lastWorking'
  return isMonthlyOnDate(pattern) ? 'monthly' : 'custom'
}

/** Every month on the 29th, 30th or 31st: the Monthly row, with a pattern for the shorter months. */
function isMonthlyOnDate(pattern: RepeatPattern | null): pattern is Extract<RepeatPattern, { kind: 'monthly-date' }> {
  return pattern?.kind === 'monthly-date' && pattern.every === 1 && pattern.date > 0
}

/** The change a row of the quick list makes for a task due on `dueDate`. */
export function presetChange(
  preset: QuickPreset,
  dueDate: string | null | undefined,
  current: RepeatPattern | null = null,
  now: Date = new Date(),
): RecurrenceChange {
  switch (preset) {
    case 'weekdays':
      return patternChange(WEEKDAYS_PATTERN, dueDate, now)
    case 'lastWorking':
      return patternChange(LAST_WORKING_DAY_PATTERN, dueDate, now)
    case 'monthly': {
      // "Monthly" on the 31st stays on the 31st while February holds the task on the 28th.
      if (isMonthlyOnDate(current)) return { ...getPresetValues('monthly'), pattern: current }
      const due = dueLocalDateOf(dueDate)
      return due
        ? patternChange({ kind: 'monthly-date', every: 1, date: Number(due.slice(8)) }, dueDate, now)
        : { ...getPresetValues('monthly'), pattern: null }
    }
    default:
      return { ...getPresetValues(preset), pattern: null }
  }
}

/** Picking `pattern`: its plain repeat, and the due date on its first day when it is not on one (section 27.3). */
function patternChange(pattern: RepeatPattern, dueDate: string | null | undefined, now: Date): RecurrenceChange {
  const { repeat_after, repeat_mode } = patternRepeat(pattern)
  const due_date = movedDue(pattern, dueDate, now)
  return { repeat_after, repeat_mode, pattern: storedPattern(pattern), ...(due_date ? { due_date } : {}) }
}

function movedDue(pattern: RepeatPattern, dueDate: string | null | undefined, now: Date): string | null {
  const due = dueLocalDateOf(dueDate)
  const first = firstPatternDay(pattern, due ?? toLocalDate(now))
  if (!due) return dateOnlyDue(first)
  if (first === due) return null
  return isDateOnly(dueDate as string) ? dateOnlyDue(first) : onLocalDay(new Date(dueDate as string), first).toISOString()
}

export function formatRecurrenceLabel(repeatAfter: number, repeatMode: number): string {
  const preset = detectRecurrencePreset(repeatAfter, repeatMode)
  if (preset === 'none') return ''
  if (preset === 'daily') return defaultT('task.recurrence.daily')
  if (preset === 'weekly') return defaultT('task.recurrence.weekly')
  if (preset === 'monthly') return defaultT('task.recurrence.monthly')
  if (preset === 'yearly') return defaultT('task.recurrence.yearly')

  if (repeatMode === 1) return defaultT('task.recurrence.monthlyCustom')
  if (repeatMode === 2) return defaultT('task.recurrence.fromCompletion', { interval: formatInterval(repeatAfter) })

  return formatInterval(repeatAfter)
}

/** Compact chip label including Pro end summary (`(5 left)` / `· until Mar 1`) when active. */
export function formatRecurrenceChipLabel(
  repeatAfter: number,
  repeatMode: number,
  rule: RepeatRule | null | undefined = null,
  proOn = false,
  translate: TranslateFn = defaultT,
  locale = 'en-US',
  todayLocalDate: LocalDate = toLocalDate(new Date()),
  pattern: RepeatPattern | null = null,
): string {
  if (repeatAfter === 0 && repeatMode === 0) return ''

  let base: string
  if (pattern) {
    base = patternLabel(pattern, translate, locale)
  } else if (repeatMode === 1) {
    base = translate('task.recurrence.monthly')
  } else if (repeatAfter === RECURRENCE_DAY) {
    base = translate('task.recurrence.daily')
  } else if (repeatAfter === RECURRENCE_WEEK) {
    base = translate('task.recurrence.weekly')
  } else if (repeatAfter === RECURRENCE_YEAR) {
    base = translate('task.recurrence.yearly')
  } else {
    base = formatInterval(repeatAfter)
  }

  let label = base
  if (repeatMode === 2 && repeatAfter > 0) {
    label = translate('task.recurrence.chipAfterDone', { label })
  }

  if (proOn && rule) {
    if (rule.count) {
      label = translate('task.recurrence.chipTimesLeft', { label, count: rule.count })
    } else if (rule.until) {
      const formatted = formatLocalMonthDay(rule.until, locale, todayLocalDate)
      if (formatted) label = translate('task.recurrence.chipUntil', { label, date: formatted })
    }
  }
  return label
}

function formatInterval(seconds: number): string {
  if (seconds % RECURRENCE_YEAR === 0) {
    const n = seconds / RECURRENCE_YEAR
    return n === 1 ? defaultT('task.recurrence.yearly') : defaultT('task.recurrence.everyYears', { count: n })
  }
  if (seconds % RECURRENCE_WEEK === 0) {
    const n = seconds / RECURRENCE_WEEK
    return n === 1 ? defaultT('task.recurrence.weekly') : defaultT('task.recurrence.everyWeeks', { count: n })
  }
  if (seconds % RECURRENCE_DAY === 0) {
    const n = seconds / RECURRENCE_DAY
    return n === 1 ? defaultT('task.recurrence.daily') : defaultT('task.recurrence.everyDays', { count: n })
  }
  const hours = Math.round(seconds / 3600)
  return defaultT('task.recurrence.everyHours', { count: hours })
}

/** One calendar month ahead of `todayLocalDate`, clamped to the target month's last day. */
export function defaultUntilDate(todayLocalDate: LocalDate = toLocalDate(new Date())): LocalDate {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(todayLocalDate)
  if (!match) return todayLocalDate
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const nextMonthZero = month // 1-based month becomes next 0-based month
  const targetYear = year + Math.floor(nextMonthZero / 12)
  const targetMonthIndex = nextMonthZero % 12
  const lastDayOfTarget = new Date(targetYear, targetMonthIndex + 1, 0).getDate()
  const clampedDay = Math.min(day, lastDayOfTarget)
  return `${String(targetYear).padStart(4, '0')}-${String(targetMonthIndex + 1).padStart(2, '0')}-${String(clampedDay).padStart(2, '0')}`
}

/** The draft of the Custom screen. The set days start on the due day (today without one). */
export function draftFromRecurrence(
  repeatAfter: number,
  repeatMode: number,
  rule: RepeatRule | null | undefined = null,
  todayLocalDate: LocalDate = toLocalDate(new Date()),
  pattern: RepeatPattern | null = null,
  dueDate: string | null | undefined = null,
): RecurrenceDraft {
  const day = dueLocalDateOf(dueDate) ?? todayLocalDate
  const date = Number(day.slice(8))
  const draft: RecurrenceDraft = {
    interval: 1,
    unit: 'weeks',
    anchor: repeatMode === 2 ? 'completion' : 'due',
    days: [weekdayOf(day)],
    monthKind: 'date',
    monthDate: date,
    monthWeek: date > 28 ? -1 : Math.ceil(date / 7),
    monthWeekday: weekdayOf(day),
    monthWorking: -1,
    ends: rule?.until ? 'until' : rule?.count ? 'count' : 'never',
    until: rule?.until ?? defaultUntilDate(todayLocalDate),
    count: rule?.count ?? 5,
    catchUp: rule?.catch_up === true,
  }
  switch (pattern?.kind) {
    case 'weekly':
      return { ...draft, unit: 'weeks', interval: pattern.every, days: pattern.days }
    case 'monthly-date':
      return { ...draft, unit: 'months', interval: pattern.every, monthKind: 'date', monthDate: pattern.date }
    case 'monthly-weekday':
      return { ...draft, unit: 'months', interval: pattern.every, monthKind: 'weekday', monthWeek: pattern.week, monthWeekday: pattern.weekday }
    case 'monthly-working':
      return { ...draft, unit: 'months', interval: pattern.every, monthKind: 'working', monthWorking: pattern.day }
  }
  if (repeatMode === 1) return { ...draft, unit: 'months' }
  if (repeatAfter <= 0) return draft
  for (const [unit, seconds] of [['years', RECURRENCE_YEAR], ['weeks', RECURRENCE_WEEK]] as const) {
    if (repeatAfter % seconds === 0) return { ...draft, unit, interval: clamp(repeatAfter / seconds, 1, 365) }
  }
  return { ...draft, unit: 'days', interval: clamp(Math.round(repeatAfter / RECURRENCE_DAY), 1, 365) }
}

/** The longest interval the draft can have: a pattern holds up to 99, a plain repeat up to 365. */
export function maxDraftInterval(draft: Pick<RecurrenceDraft, 'unit' | 'days'>): number {
  return draft.unit === 'months' || (draft.unit === 'weeks' && draft.days.length > 1) ? MAX_PATTERN_EVERY : 365
}

const draftInterval = (draft: RecurrenceDraft): number => clamp(Math.round(draft.interval), 1, maxDraftInterval(draft))

/** Repeating from the completion has no set days: not for months, nor for more than one weekday (27.6). */
export function completionAllowed(draft: Pick<RecurrenceDraft, 'unit' | 'days'>): boolean {
  return draft.unit !== 'months' && !(draft.unit === 'weeks' && draft.days.length > 1)
}

/** Where the draft repeats from, with a kept "completion" left out while it is not offered. */
export function draftAnchor(draft: RecurrenceDraft): RecurrenceAnchor {
  return completionAllowed(draft) ? draft.anchor : 'due'
}

/** The set days of a week or month draft, or null (days, years, from the completion). */
export function draftPattern(draft: RecurrenceDraft): RepeatPattern | null {
  if (draftAnchor(draft) === 'completion') return null
  const every = draftInterval(draft)
  if (draft.unit === 'weeks') return { kind: 'weekly', every, days: [...draft.days].sort((a, b) => a - b) }
  if (draft.unit !== 'months') return null
  switch (draft.monthKind) {
    case 'date':
      return { kind: 'monthly-date', every, date: draft.monthDate }
    case 'weekday':
      return { kind: 'monthly-weekday', every, week: draft.monthWeek, weekday: draft.monthWeekday }
    case 'working':
      return { kind: 'monthly-working', every, day: draft.monthWorking }
  }
}

/** The first three days a draft comes to (its first day included); none from the completion or without a day to count from. */
export function draftNextDays(draft: RecurrenceDraft, dueDate: string | null | undefined, todayLocalDate: LocalDate = toLocalDate(new Date())): LocalDate[] {
  const due = dueLocalDateOf(dueDate)
  const pattern = draftPattern(draft)
  if (pattern) return patternDays(pattern, due ?? todayLocalDate, 3)
  if (!due || draftAnchor(draft) === 'completion') return []
  const step = draftInterval(draft) * (draft.unit === 'years' ? 365 : 1)
  const [year, month, day] = due.split('-').map(Number)
  return [0, 1, 2].map((n) => toLocalDate(new Date(year, month - 1, day + n * step)))
}

export function recurrenceFromDraft(
  draft: RecurrenceDraft,
  proOn: boolean,
  existingRule?: RepeatRule | null,
  dueDate: string | null | undefined = null,
  now: Date = new Date(),
): RecurrenceChange & { rule: RepeatRule | null } {
  const anchor = draftAnchor(draft)
  const pattern = draftPattern(draft)
  const change: RecurrenceChange = pattern
    ? patternChange(pattern, dueDate, now)
    : {
        repeat_after: draftInterval(draft) * (draft.unit === 'years' ? RECURRENCE_YEAR : draft.unit === 'weeks' ? RECURRENCE_WEEK : RECURRENCE_DAY),
        repeat_mode: anchor === 'completion' ? 2 : 0,
        pattern: null,
      }
  if (!proOn) return { ...change, rule: existingRule ?? null }

  const rule = buildCleanRepeatRule(
    {
      ends: draft.ends,
      until: draft.until,
      count: draft.count,
      catchUp: anchor === 'due' && draft.catchUp,
    },
    existingRule,
  )
  return { ...change, rule }
}

/** Builds a clean synced Pro RepeatRule, preserving unknown fields if present, or returns null when empty. */
export function buildCleanRepeatRule(
  fields: { ends: RecurrenceEndKind; until?: string; count?: number; catchUp: boolean },
  existingRule?: RepeatRule | null,
): RepeatRule | null {
  const clean: RepeatRule = {}
  if (existingRule) {
    for (const [key, value] of Object.entries(existingRule)) {
      if (key !== 'until' && key !== 'count' && key !== 'catch_up') clean[key] = value
    }
  }
  let anyKnown = false
  if (fields.ends === 'until' && fields.until && /^\d{4}-\d{2}-\d{2}$/.test(fields.until)) {
    clean.until = fields.until
    anyKnown = true
  } else if (fields.ends === 'count' && typeof fields.count === 'number' && Number.isFinite(fields.count)) {
    clean.count = clamp(Math.floor(fields.count), 1, 999)
    anyKnown = true
  }
  if (fields.catchUp) {
    clean.catch_up = true
    anyKnown = true
  }
  return anyKnown ? clean : null
}

/** Local calendar date (`YYYY-MM-DD`) of a Vikunja due_date string, or null when unset/invalid. */
export function dueLocalDateOf(dueDate: string | null | undefined): LocalDate | null {
  if (isNoDueDate(dueDate)) return null
  const parsed = new Date(dueDate as string)
  if (Number.isNaN(parsed.getTime())) return null
  return toLocalDate(parsed)
}

function localNoon(localDate: LocalDate): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(localDate)
  if (!match) return null
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12, 0, 0, 0)
}

export function formatLocalMonthDay(
  localDate: LocalDate,
  locale = 'en-US',
  todayLocalDate: LocalDate = toLocalDate(new Date()),
): string {
  const date = localNoon(localDate)
  if (!date) return ''
  const sameYear = localDate.slice(0, 4) === todayLocalDate.slice(0, 4)
  return new Intl.DateTimeFormat(locale, sameYear ? { month: 'short', day: 'numeric' } : { month: 'short', day: 'numeric', year: 'numeric' }).format(date)
}

export type PresetHints = Record<QuickPreset, string>

export function formatPresetHints(
  dueDate: string | null | undefined,
  translate: TranslateFn = defaultT,
  locale = 'en-US',
  pattern: RepeatPattern | null = null,
): PresetHints {
  const local = dueLocalDateOf(dueDate)
  const noon = local ? localNoon(local) : null
  const fixed = {
    daily: translate('task.recurrence.hintDaily'),
    weekdays: translate('task.recurrence.hintWeekdays'),
    lastWorking: translate('task.recurrence.hintEveryMonth'),
  }
  if (!noon) {
    return {
      ...fixed,
      weekly: translate('task.recurrence.hintWeekly'),
      monthly: translate('task.recurrence.hintMonthly'),
      yearly: translate('task.recurrence.hintYearly'),
    }
  }
  const weekday = new Intl.DateTimeFormat(locale, { weekday: 'long' }).format(noon)
  const monthDay = new Intl.DateTimeFormat(locale, { month: 'long', day: 'numeric' }).format(noon)
  return {
    ...fixed,
    weekly: translate('task.recurrence.hintWeeklyDay', { weekday }),
    monthly: translate('task.recurrence.hintMonthlyDay', { day: ordinalDay(isMonthlyOnDate(pattern) ? pattern.date : noon.getDate(), locale) }),
    yearly: monthDay,
  }
}

export function formatDraftSummary(
  draft: RecurrenceDraft,
  dueDate: string | null | undefined,
  proOn: boolean,
  translate: TranslateFn = defaultT,
  locale = 'en-US',
  todayLocalDate: LocalDate = toLocalDate(new Date()),
): string {
  const effInterval = draftInterval(draft)
  const effAnchor = draftAnchor(draft)
  const pattern = draftPattern(draft)
  const local = dueLocalDateOf(dueDate)
  const noon = local ? localNoon(local) : null

  let sentence: string
  if (effAnchor === 'completion') {
    const interval =
      draft.unit === 'years'
        ? translate('task.recurrence.summaryCompletionYear', { count: effInterval })
        : draft.unit === 'weeks'
          ? translate('task.recurrence.summaryCompletionWeek', { count: effInterval })
          : translate('task.recurrence.summaryCompletionDay', { count: effInterval })
    sentence = translate('task.recurrence.summaryFromCompletion', { interval })
  } else {
    let frequency: string
    if (pattern) {
      frequency = patternSentence(pattern, translate, locale)
    } else if (draft.unit === 'days') {
      frequency = effInterval === 1
        ? translate('task.recurrence.summaryEveryDay')
        : translate('task.recurrence.summaryEveryDays', { count: effInterval })
    } else {
      if (noon && effInterval === 1) {
        const monthDay = new Intl.DateTimeFormat(locale, { month: 'long', day: 'numeric' }).format(noon)
        frequency = translate('task.recurrence.summaryEveryYearOn', { date: monthDay })
      } else {
        frequency = effInterval === 1
          ? translate('task.recurrence.summaryEveryYear')
          : translate('task.recurrence.summaryEveryYears', { count: effInterval })
      }
    }
    sentence = translate('task.recurrence.summaryFromDue', { frequency })
  }

  if (proOn) {
    if (draft.ends === 'until' && draft.until) {
      const date = formatLocalMonthDay(draft.until, locale, todayLocalDate)
      if (date) sentence += translate('pro.repeat.summaryUntil', { date })
    } else if (draft.ends === 'count') {
      const count = clamp(Math.floor(draft.count), 1, 999)
      sentence += count === 1
        ? translate('pro.repeat.summaryFinal')
        : translate('pro.repeat.summaryTimesTotal', { count })
    }
    if (effAnchor === 'due' && draft.catchUp) {
      sentence += ` · ${translate('pro.repeat.summarySkipsMissed')}`
    }
  }

  return sentence
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min
  return Math.max(min, Math.min(max, value))
}
