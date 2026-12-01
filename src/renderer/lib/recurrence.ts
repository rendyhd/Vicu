import type { RepeatRule } from '../../shared/pro/prefs'
import { isNoDueDate, toLocalDate, type LocalDate } from '../../shared/due-dates'
import { t as defaultT, type TranslationKey } from '../../shared/i18n'

export const RECURRENCE_DAY = 86_400
export const RECURRENCE_WEEK = 7 * RECURRENCE_DAY
export const RECURRENCE_YEAR = 365 * RECURRENCE_DAY

export type RecurrencePreset = 'daily' | 'weekly' | 'monthly' | 'yearly' | 'custom' | 'none'
export type RecurrenceUnit = 'days' | 'weeks' | 'months' | 'years'
export type RecurrenceAnchor = 'due' | 'completion'
export type RecurrenceEndKind = 'never' | 'until' | 'count'

export interface RecurrenceValues {
  repeat_after: number
  repeat_mode: number
}

export interface RecurrenceDraft {
  /** 1..365; preserved even while `unit === 'months'` so switching back restores it. */
  interval: number
  unit: RecurrenceUnit
  /** Preserved even while `unit === 'months'` so switching back restores it. */
  anchor: RecurrenceAnchor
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
): RecurrencePreset {
  const base = detectRecurrencePreset(repeatAfter, repeatMode)
  if (base === 'none') return 'none'
  if (proOn && hasActiveProRepeatRule(rule)) return 'custom'
  return base
}

export function formatRecurrenceLabel(repeatAfter: number, repeatMode: number): string {
  const preset = detectRecurrencePreset(repeatAfter, repeatMode)
  if (preset === 'none') return ''
  if (preset !== 'custom') return preset.charAt(0).toUpperCase() + preset.slice(1)

  if (repeatMode === 1) return 'Monthly (custom)'
  if (repeatMode === 2) return formatInterval(repeatAfter) + ' (from completion)'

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
): string {
  if (repeatAfter === 0 && repeatMode === 0) return ''

  let base: string
  if (repeatMode === 1) {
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
    return n === 1 ? 'Yearly' : `Every ${n} years`
  }
  if (seconds % RECURRENCE_WEEK === 0) {
    const n = seconds / RECURRENCE_WEEK
    return n === 1 ? 'Weekly' : `Every ${n} weeks`
  }
  if (seconds % RECURRENCE_DAY === 0) {
    const n = seconds / RECURRENCE_DAY
    return n === 1 ? 'Daily' : `Every ${n} days`
  }
  const hours = Math.round(seconds / 3600)
  return `Every ${hours} hours`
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

export function draftFromRecurrence(
  repeatAfter: number,
  repeatMode: number,
  rule: RepeatRule | null | undefined = null,
  todayLocalDate: LocalDate = toLocalDate(new Date()),
): RecurrenceDraft {
  const ends: RecurrenceEndKind = rule?.until ? 'until' : rule?.count ? 'count' : 'never'
  const until = rule?.until ?? defaultUntilDate(todayLocalDate)
  const count = rule?.count ?? 5
  const catchUp = rule?.catch_up === true

  if (repeatMode === 1) {
    return { interval: 1, unit: 'months', anchor: 'due', ends, until, count, catchUp }
  }
  if (repeatAfter <= 0) {
    return { interval: 1, unit: 'weeks', anchor: 'due', ends, until, count, catchUp }
  }

  const anchor: RecurrenceAnchor = repeatMode === 2 ? 'completion' : 'due'
  if (repeatAfter >= RECURRENCE_YEAR && repeatAfter % RECURRENCE_YEAR === 0) {
    return {
      interval: clamp(repeatAfter / RECURRENCE_YEAR, 1, 365),
      unit: 'years',
      anchor,
      ends,
      until,
      count,
      catchUp,
    }
  }
  if (repeatAfter >= RECURRENCE_WEEK && repeatAfter % RECURRENCE_WEEK === 0) {
    return {
      interval: clamp(repeatAfter / RECURRENCE_WEEK, 1, 365),
      unit: 'weeks',
      anchor,
      ends,
      until,
      count,
      catchUp,
    }
  }
  return {
    interval: clamp(Math.round(repeatAfter / RECURRENCE_DAY), 1, 365),
    unit: 'days',
    anchor,
    ends,
    until,
    count,
    catchUp,
  }
}

export function recurrenceFromDraft(
  draft: RecurrenceDraft,
  proOn: boolean,
  existingRule?: RepeatRule | null,
): RecurrenceValues & { rule: RepeatRule | null } {
  const isMonthly = draft.unit === 'months'
  const effInterval = isMonthly ? 1 : clamp(Math.round(draft.interval), 1, 365)
  const effAnchor: RecurrenceAnchor = isMonthly ? 'due' : draft.anchor

  const repeat_after = isMonthly
    ? 0
    : effInterval *
      (draft.unit === 'years' ? RECURRENCE_YEAR : draft.unit === 'weeks' ? RECURRENCE_WEEK : RECURRENCE_DAY)
  const repeat_mode = isMonthly ? 1 : effAnchor === 'completion' ? 2 : 0

  if (!proOn) return { repeat_after, repeat_mode, rule: existingRule ?? null }

  const rule = buildCleanRepeatRule(
    {
      ends: draft.ends,
      until: draft.until,
      count: draft.count,
      catchUp: effAnchor === 'due' && draft.catchUp,
    },
    existingRule,
  )
  return { repeat_after, repeat_mode, rule }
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

export function ordinalDay(day: number, locale = 'en-US'): string {
  if (!locale.toLowerCase().startsWith('en')) return String(day)
  const mod100 = day % 100
  if (mod100 >= 11 && mod100 <= 13) return `${day}th`
  switch (day % 10) {
    case 1:
      return `${day}st`
    case 2:
      return `${day}nd`
    case 3:
      return `${day}rd`
    default:
      return `${day}th`
  }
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

export interface PresetHints {
  daily: string
  weekly: string
  monthly: string
  yearly: string
}

export function formatPresetHints(
  dueDate: string | null | undefined,
  translate: TranslateFn = defaultT,
  locale = 'en-US',
): PresetHints {
  const local = dueLocalDateOf(dueDate)
  const noon = local ? localNoon(local) : null
  if (!noon) {
    return {
      daily: translate('task.recurrence.hintDaily'),
      weekly: translate('task.recurrence.hintWeekly'),
      monthly: translate('task.recurrence.hintMonthly'),
      yearly: translate('task.recurrence.hintYearly'),
    }
  }
  const weekday = new Intl.DateTimeFormat(locale, { weekday: 'long' }).format(noon)
  const monthDay = new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric' }).format(noon)
  return {
    daily: translate('task.recurrence.hintDaily'),
    weekly: translate('task.recurrence.hintWeeklyDay', { weekday }),
    monthly: translate('task.recurrence.hintMonthlyDay', { day: ordinalDay(noon.getDate(), locale) }),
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
  const isMonthly = draft.unit === 'months'
  const effInterval = isMonthly ? 1 : clamp(Math.round(draft.interval), 1, 365)
  const effAnchor: RecurrenceAnchor = isMonthly ? 'due' : draft.anchor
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
    if (isMonthly) {
      frequency = noon
        ? translate('task.recurrence.summaryEveryMonthOn', { day: ordinalDay(noon.getDate(), locale) })
        : translate('task.recurrence.summaryEveryMonth')
    } else if (draft.unit === 'days') {
      frequency = effInterval === 1
        ? translate('task.recurrence.summaryEveryDay')
        : translate('task.recurrence.summaryEveryDays', { count: effInterval })
    } else if (draft.unit === 'weeks') {
      if (noon) {
        const weekday = new Intl.DateTimeFormat(locale, { weekday: 'long' }).format(noon)
        frequency = effInterval === 1
          ? translate('task.recurrence.summaryEveryWeekOn', { weekday })
          : translate('task.recurrence.summaryEveryWeeksOn', { count: effInterval, weekday })
      } else {
        frequency = effInterval === 1
          ? translate('task.recurrence.summaryEveryWeek')
          : translate('task.recurrence.summaryEveryWeeks', { count: effInterval })
      }
    } else {
      if (noon && effInterval === 1) {
        const monthDay = new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric' }).format(noon)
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

  return `${sentence}.`
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min
  return Math.max(min, Math.min(max, value))
}
