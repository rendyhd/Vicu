/**
 * Repeat patterns (docs/cross-app-semantics-v1.md section 27): the set days a task repeats on, which
 * Vikunja cannot hold (every weekday, the first Monday, the last working day, the 31st). The pattern
 * is the synced preference `repeat_pattern.<taskId>`; the task itself keeps a plain Vikunja repeat
 * beside it, and the pattern applies only while that repeat is there. Completing sends the next
 * dates instead of `{ "done": true }`. Both apps run the `repeatPatterns` vectors.
 *
 * Only imports its siblings, so every tsconfig can include it.
 */
import { addLocalDays, dateOnlyDue, diffLocalDays, isDateOnly, isNoDueDate, isoWeekday, startOfWeek, toLocalDate, type LocalDate } from './due-dates'

export const REPEAT_PATTERN_KEY_PREFIX = 'repeat_pattern.'

/** The longest interval a pattern holds. */
export const MAX_PATTERN_EVERY = 99

export type RepeatPattern =
  /** On these weekdays (0 Sunday to 6 Saturday), every `every` weeks; weeks start on Monday. */
  | { kind: 'weekly'; every: number; days: number[] }
  /** On this date, or the last day (-1); a month without the date uses its last day. */
  | { kind: 'monthly-date'; every: number; date: number }
  /** On the nth weekday of the month (1 to 4), or the last one (-1). */
  | { kind: 'monthly-weekday'; every: number; week: number; weekday: number }
  /** On the month's first (1) or last (-1) day from Monday to Friday. */
  | { kind: 'monthly-working'; every: number; day: number }

/** The fields of a task the rules read. */
export interface PatternTask {
  due_date?: unknown
  start_date?: unknown
  end_date?: unknown
  repeat_after?: unknown
  repeat_mode?: unknown
  reminders?: unknown
}

const DAY = 86400
const WORKING_DAYS = [1, 2, 3, 4, 5]

export const WEEKDAYS_PATTERN: RepeatPattern = { kind: 'weekly', every: 1, days: WORKING_DAYS }
export const LAST_WORKING_DAY_PATTERN: RepeatPattern = { kind: 'monthly-working', every: 1, day: -1 }

// --- Reading -------------------------------------------------------------------------------------

export function repeatPatternKey(taskId: number): string {
  return `${REPEAT_PATTERN_KEY_PREFIX}${taskId}`
}

/** The task a `repeat_pattern.<taskId>` key names (a negative id: a task not on the server yet), or null. */
export function taskIdOfPatternKey(key: string): number | null {
  const match = /^repeat_pattern\.(-?[1-9]\d*)$/.exec(key)
  return match ? Number(match[1]) : null
}

const within = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max

/** The pattern `value` holds, or null when it is not one this version reads (it is then ignored and kept). */
export function readRepeatPattern(value: unknown): RepeatPattern | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  const v = value as Record<string, unknown>
  const every = v.every === undefined ? 1 : v.every
  if (!within(every, 1, MAX_PATTERN_EVERY)) return null
  switch (v.kind) {
    case 'weekly': {
      if (!Array.isArray(v.days) || v.days.length === 0 || !v.days.every((day) => within(day, 0, 6))) return null
      return { kind: 'weekly', every, days: [...new Set(v.days as number[])].sort((a, b) => a - b) }
    }
    case 'monthly-date':
      return v.date === -1 || within(v.date, 1, 31) ? { kind: 'monthly-date', every, date: v.date as number } : null
    case 'monthly-weekday':
      return (v.week === -1 || within(v.week, 1, 4)) && within(v.weekday, 0, 6)
        ? { kind: 'monthly-weekday', every, week: v.week as number, weekday: v.weekday }
        : null
    case 'monthly-working':
      return v.day === 1 || v.day === -1 ? { kind: 'monthly-working', every, day: v.day } : null
    default:
      return null
  }
}

export const samePattern = (a: RepeatPattern | null | undefined, b: RepeatPattern | null | undefined): boolean =>
  JSON.stringify(a ?? null) === JSON.stringify(b ?? null)

/** Monday to Friday, whatever the interval. */
export function isWorkingWeek(days: readonly number[]): boolean {
  return days.length === 5 && WORKING_DAYS.every((day) => days.includes(day))
}

// --- Vikunja's own repeat ------------------------------------------------------------------------

export interface PatternRepeat {
  repeat_after: number
  repeat_mode: number
  /** Vikunja does exactly this by itself: no pattern is written. */
  plain: boolean
}

/** The plain repeat the task holds beside the pattern (section 27.2). */
export function patternRepeat(pattern: RepeatPattern): PatternRepeat {
  if (pattern.kind === 'weekly') {
    const plain = pattern.days.length === 1
    return { repeat_after: plain || pattern.every > 1 ? pattern.every * 7 * DAY : DAY, repeat_mode: 0, plain }
  }
  const plain = pattern.kind === 'monthly-date' && pattern.every === 1 && pattern.date >= 1 && pattern.date <= 28
  return pattern.every === 1 ? { repeat_after: 0, repeat_mode: 1, plain } : { repeat_after: pattern.every * 30 * DAY, repeat_mode: 0, plain }
}

/** What is stored for the pattern: nothing when Vikunja does it by itself. */
export function storedPattern(pattern: RepeatPattern): RepeatPattern | null {
  return patternRepeat(pattern).plain ? null : pattern
}

/** Whether the pattern counts for this task: it holds exactly the repeat the pattern goes with. */
export function patternApplies(pattern: RepeatPattern | null | undefined, task: PatternTask | null | undefined): pattern is RepeatPattern {
  if (!pattern || !task) return false
  const repeat = patternRepeat(pattern)
  return (task.repeat_after ?? 0) === repeat.repeat_after && (task.repeat_mode ?? 0) === repeat.repeat_mode
}

/** The task's pattern from the synced values, when it applies. */
export function patternOfTask(values: Readonly<Record<string, unknown>>, task: PatternTask & { id: number }): RepeatPattern | null {
  const pattern = readRepeatPattern(values[repeatPatternKey(task.id)])
  return patternApplies(pattern, task) ? pattern : null
}

// --- Days ----------------------------------------------------------------------------------------

/** 0 Sunday to 6 Saturday. */
export const weekdayOf = (day: LocalDate): number => isoWeekday(day) % 7

const pad = (n: number) => String(n).padStart(2, '0')
const dayIn = (year: number, month: number, date: number): LocalDate => `${year}-${pad(month + 1)}-${pad(date)}`
const monthLength = (year: number, month: number): number => new Date(year, month + 1, 0).getDate()

/** The pattern's one day in a month (`month` counts on past 11). */
function dayOfMonth(pattern: Exclude<RepeatPattern, { kind: 'weekly' }>, year: number, month: number): LocalDate {
  const y = year + Math.floor(month / 12)
  const m = ((month % 12) + 12) % 12
  const length = monthLength(y, m)
  if (pattern.kind === 'monthly-date') return dayIn(y, m, pattern.date === -1 ? length : Math.min(pattern.date, length))
  const fromEnd = pattern.kind === 'monthly-working' ? pattern.day === -1 : pattern.week === -1
  const fits = (day: LocalDate) => (pattern.kind === 'monthly-working' ? isoWeekday(day) <= 5 : weekdayOf(day) === pattern.weekday)
  let date = fromEnd ? length : 1
  while (!fits(dayIn(y, m, date))) date += fromEnd ? -1 : 1
  if (pattern.kind === 'monthly-weekday' && pattern.week > 1) date += 7 * (pattern.week - 1)
  return dayIn(y, m, date)
}

/** The next day of the pattern after `day`, its weeks or months counted from `day`'s own (section 27.3). */
export function nextPatternDay(pattern: RepeatPattern, day: LocalDate): LocalDate {
  if (pattern.kind === 'weekly') {
    const monday = startOfWeek(day, 'monday')
    for (let next = addLocalDays(day, 1); ; next = addLocalDays(next, 1)) {
      const week = diffLocalDays(monday, startOfWeek(next, 'monday')) / 7
      if (week % pattern.every === 0 && pattern.days.includes(weekdayOf(next))) return next
    }
  }
  const [year, month] = day.split('-').map(Number)
  const same = dayOfMonth(pattern, year, month - 1)
  return same > day ? same : dayOfMonth(pattern, year, month - 1 + pattern.every)
}

/** The first day of the pattern on or after `from`, the interval left out of account. */
export function firstPatternDay(pattern: RepeatPattern, from: LocalDate): LocalDate {
  return nextPatternDay({ ...pattern, every: 1 }, addLocalDays(from, -1))
}

/** The first `count` days from `from` on. */
export function patternDays(pattern: RepeatPattern, from: LocalDate, count: number): LocalDate[] {
  const days = [firstPatternDay(pattern, from)]
  while (days.length < count) days.push(nextPatternDay(pattern, days[days.length - 1]))
  return days
}

// --- Dates ---------------------------------------------------------------------------------------

const instantOf = (value: unknown): Date | null => {
  if (typeof value !== 'string' || isNoDueDate(value)) return null
  const parsed = new Date(value)
  return Number.isNaN(parsed.getTime()) ? null : parsed
}

/** `at` on another local day at the same wall-clock time. */
export function onLocalDay(at: Date, day: LocalDate): Date {
  const [year, month, date] = day.split('-').map(Number)
  return new Date(year, month - 1, date, at.getHours(), at.getMinutes(), at.getSeconds())
}

/** The due date after one step of the pattern, the weekly kind not yet held against the clock. */
export function patternStep(pattern: RepeatPattern, due: Date): Date {
  const day = nextPatternDay(pattern, toLocalDate(due))
  return isDateOnly(due.toISOString()) ? new Date(dateOnlyDue(day)) : onLocalDay(due, day)
}

/** The due date a completion at `now` leads to (section 27.4). */
export function nextPatternDue(pattern: RepeatPattern, due: Date, now: Date): Date {
  let next = patternStep(pattern, due)
  if (pattern.kind === 'weekly') while (next.getTime() <= now.getTime()) next = patternStep(pattern, next)
  return next
}

interface ReminderLike {
  reminder?: unknown
  relative_to?: unknown
}

/**
 * The fields that put a task's dates on `next`: the due date, and the start, the end and reminders
 * at a moment moved by the same number of days. Reminders are left out when all of them count from
 * one of the dates, because the server moves those.
 */
export function movedDates(task: PatternTask, due: Date, next: Date): Record<string, unknown> {
  const days = diffLocalDays(toLocalDate(due), toLocalDate(next))
  const moved = (at: Date) => onLocalDay(at, addLocalDays(toLocalDate(at), days)).toISOString()
  const patch: Record<string, unknown> = { due_date: next.toISOString() }
  const start = instantOf(task.start_date)
  const end = instantOf(task.end_date)
  if (start) patch.start_date = moved(start)
  if (end) patch.end_date = moved(end)
  const reminders = Array.isArray(task.reminders) ? (task.reminders as ReminderLike[]) : []
  if (reminders.some((reminder) => !reminder.relative_to && instantOf(reminder.reminder))) {
    patch.reminders = reminders.map((reminder) => {
      const at = reminder.relative_to ? null : instantOf(reminder.reminder)
      return at ? { ...reminder, reminder: moved(at) } : reminder
    })
  }
  return patch
}

/**
 * What completing the task sends instead of `{ done: true }`, or null when it is completed as always:
 * no pattern that applies, or no due date to count from.
 */
export function patternCompletion(task: PatternTask, pattern: RepeatPattern | null | undefined, now: Date): Record<string, unknown> | null {
  if (!patternApplies(pattern, task)) return null
  const due = instantOf(task.due_date)
  return due ? movedDates(task, due, nextPatternDue(pattern, due, now)) : null
}

// --- Words ---------------------------------------------------------------------------------------

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const ORDINALS: Record<string, string> = { '1': 'first', '2': 'second', '3': 'third', '4': 'fourth', '-1': 'last' }

/** Monday first, Sunday last. */
export const mondayFirst = (days: readonly number[]): number[] => [...days].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7))

const ordinal = (n: number): string => {
  const suffix = n % 100 >= 11 && n % 100 <= 13 ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th')
  return `${n}${suffix}`
}

/** The pattern in plain English (section 27.5), for the assistant; the screens use the catalog. */
export function patternText(pattern: RepeatPattern): string {
  const unit = pattern.kind === 'weekly' ? 'week' : 'month'
  const every = pattern.every === 1 ? `every ${unit}` : `every ${pattern.every} ${unit}s`
  switch (pattern.kind) {
    case 'weekly': {
      if (isWorkingWeek(pattern.days)) return pattern.every === 1 ? 'every weekday' : `${every} on weekdays`
      const names = mondayFirst(pattern.days).map((day) => (pattern.days.length > 2 ? DAY_NAMES[day].slice(0, 3) : DAY_NAMES[day]))
      const last = names.pop()
      return `${every} on ${names.length > 0 ? `${names.join(', ')} and ${last}` : last}`
    }
    case 'monthly-date':
      return `${every} on the ${pattern.date === -1 ? 'last day' : ordinal(pattern.date)}`
    case 'monthly-weekday':
      return `${every} on the ${ORDINALS[pattern.week]} ${DAY_NAMES[pattern.weekday]}`
    case 'monthly-working':
      return `${every} on the ${ORDINALS[pattern.day]} working day`
  }
}
