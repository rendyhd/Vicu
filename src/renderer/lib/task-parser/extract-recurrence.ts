import type { ParsedToken, ParsedRecurrence } from './types'
import { WEEKDAY_WORDS } from './extract-dates'
import { ZH_WEEKDAY_MAP } from './zh-dates'
import { WEEKDAYS_PATTERN, readRepeatPattern, storedPattern, type RepeatPattern } from '../../../shared/repeat-pattern'

type RecurrenceUnit = ParsedRecurrence['unit']

const SHORTHAND: Record<string, { interval: number; unit: RecurrenceUnit }> = {
  daily: { interval: 1, unit: 'day' },
  weekly: { interval: 1, unit: 'week' },
  monthly: { interval: 1, unit: 'month' },
  yearly: { interval: 1, unit: 'year' },
  annually: { interval: 1, unit: 'year' },
  biweekly: { interval: 2, unit: 'week' },
  fortnightly: { interval: 2, unit: 'week' },
}

const UNIT_MAP: Record<string, RecurrenceUnit> = {
  day: 'day',
  days: 'day',
  week: 'week',
  weeks: 'week',
  month: 'month',
  months: 'month',
  year: 'year',
  years: 'year',
}

/**
 * A weekday named after "every" ("every monday"). The recurrence token covers only the word
 * "every" while the weekday is still available as the due date; `weekday` is the region of the
 * weekday word, which the caller either leaves to the date extractor (no other date in the
 * input) or claims for the recurrence (another date is present).
 */
export interface WeekdayAnchor {
  start: number
  end: number
}

/** A phrase that names set days ("every last working day"), all of it consumed; the caller finds the due date. */
export interface PatternPhrase {
  pattern: RepeatPattern
  start: number
  end: number
}

// --- Set days (section 5.2 and section 27) ---

const EVERY = '(?:^|(?<=\\s))every\\s+'
const END = '(?=\\s|$)'
const OF_MONTH = '\\s+of\\s+(?:the|each|every)\\s+month'
/** `of the month` may follow; any other `of` ("every first monday of advent") makes it no repeat. */
const MAYBE_OF_MONTH = `(?:${OF_MONTH})?(?!\\s+of\\s)`
const ORDINAL = 'first|1st|second|2nd|third|3rd|fourth|4th|last'
const WORKING_DAY = 'working\\s+day|workday|weekday|business\\s+day'
const DAY_LIST = `(?:${WEEKDAY_WORDS})(?:(?:\\s*,\\s*(?:and\\s+)?|\\s+and\\s+|\\s*&\\s*)(?:${WEEKDAY_WORDS}))*`

const WEEKS: Record<string, number> = { first: 1, '1st': 1, second: 2, '2nd': 2, third: 3, '3rd': 3, fourth: 4, '4th': 4, last: -1 }
const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']
const weekdayOfWord = (word: string): number => WEEKDAYS.indexOf(word.slice(0, 3).toLowerCase())
const weekdaysIn = (list: string): number[] => [...list.matchAll(new RegExp(`(?<![\\p{L}\\p{M}\\p{N}_])(?:${WEEKDAY_WORDS})(?![\\p{L}\\p{M}\\p{N}_])`, 'giu'))].map((m) => weekdayOfWord(m[0]))
const everyOf = (digits: string | undefined): number => (digits ? Number(digits) : 1)

/** "first monday", "last working day", or null ("second working day" is nothing). */
function nthDay(ordinal: string, day: string, every: number): unknown {
  const week = WEEKS[ordinal.toLowerCase()]
  const weekday = weekdayOfWord(day)
  if (!new RegExp(`^(?:${WORKING_DAY})$`, 'i').test(day)) return { kind: 'monthly-weekday', every, week, weekday }
  return week === 1 || week === -1 ? { kind: 'monthly-working', every, day: week } : null
}

const PATTERN_PHRASES: Array<{ re: RegExp; read: (m: RegExpExecArray) => unknown }> = [
  {
    re: new RegExp(`${EVERY}(?:(\\d{1,2})\\s+)?weeks?\\s+on\\s+(weekdays|${DAY_LIST})${END}`, 'gi'),
    read: (m) => ({ kind: 'weekly', every: everyOf(m[1]), days: /^weekdays$/i.test(m[2]) ? [1, 2, 3, 4, 5] : weekdaysIn(m[2]) }),
  },
  {
    re: new RegExp(`${EVERY}(?:(\\d{1,2})\\s+)?months?\\s+on\\s+the\\s+(?:(last\\s+day)|(${ORDINAL})\\s+(${WEEKDAY_WORDS}|${WORKING_DAY})|(\\d{1,2})(?:st|nd|rd|th)?)${END}`, 'gi'),
    read: (m) =>
      m[3] !== undefined ? nthDay(m[3], m[4], everyOf(m[1])) : { kind: 'monthly-date', every: everyOf(m[1]), date: m[2] ? -1 : Number(m[5]) },
  },
  { re: new RegExp(`${EVERY}(?:weekday|workday|working\\s+day)${END}`, 'gi'), read: () => WEEKDAYS_PATTERN },
  {
    re: new RegExp(`${EVERY}(${DAY_LIST})${END}`, 'gi'),
    read: (m) => {
      const days = weekdaysIn(m[1])
      return new Set(days).size > 1 ? { kind: 'weekly', every: 1, days } : null
    },
  },
  { re: new RegExp(`${EVERY}(${ORDINAL})\\s+(${WEEKDAY_WORDS}|${WORKING_DAY})${MAYBE_OF_MONTH}${END}`, 'gi'), read: (m) => nthDay(m[1], m[2], 1) },
  {
    re: new RegExp(`${EVERY}(?:(last\\s+day)|(\\d{1,2})(?:st|nd|rd|th))${OF_MONTH}${END}`, 'gi'),
    read: (m) => ({ kind: 'monthly-date', every: 1, date: m[1] ? -1 : Number(m[2]) }),
  },
]

const ZH_NUM_MAP: Record<string, number> = {
  一: 1,
  二: 2,
  两: 2,
  兩: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  七: 7,
  八: 8,
  九: 9,
  十: 10,
}

const ZH_UNIT_MAP: Record<string, RecurrenceUnit> = {
  天: 'day',
  周: 'week',
  星期: 'week',
  个星期: 'week',
  礼拜: 'week',
  个礼拜: 'week',
  月: 'month',
  个月: 'month',
  年: 'year',
}

function zhWeekdaysIn(list: string): number[] {
  const days: number[] = []
  for (const ch of list) {
    const iso = ZH_WEEKDAY_MAP[ch]
    if (iso !== undefined) days.push(iso === 7 ? 0 : iso)
  }
  return [...new Set(days)].sort((a, b) => a - b)
}

function findZhPatternPhrase(input: string, consumed: ReadonlyArray<{ start: number; end: number }>): PatternPhrase | null {
  if (!/[\u4E00-\u9FFF]/.test(input)) return null
  const rules: Array<{ re: RegExp; read: (m: RegExpExecArray) => unknown }> = [
    // 每个工作日 / 每工作日
    { re: /每个?工作日/g, read: () => WEEKDAYS_PATTERN },
    // 每周一、三、五 / 每周一和周四
    {
      re: /每(?:周|星期|礼拜)([一二三四五六日天](?:[、,，和与及](?:周|星期|礼拜)?[一二三四五六日天])+)/g,
      read: (m) => {
        const days = zhWeekdaysIn(m[1])
        return days.length > 1 ? { kind: 'weekly', every: 1, days } : null
      },
    },
    // 每月最后一天 / 每2个月最后一天 / 每月15号 / 每2个月15日
    {
      re: /每(?:(\d{1,2})个|个)?月(?:(最后一天)|(\d{1,2})[日号])/g,
      read: (m) => ({
        kind: 'monthly-date',
        every: m[1] ? Number(m[1]) : 1,
        date: m[2] ? -1 : Number(m[3]),
      }),
    },
  ]
  for (const { re, read } of rules) {
    for (const match of input.matchAll(re)) {
      const start = match.index!
      const end = start + match[0].length
      if (consumed.some((c) => start < c.end && end > c.start)) continue
      const pattern = readRepeatPattern(read(match as RegExpExecArray))
      if (pattern) return { pattern, start, end }
    }
  }
  return null
}

function findPatternPhrase(input: string, consumed: ReadonlyArray<{ start: number; end: number }>): PatternPhrase | null {
  for (const { re, read } of PATTERN_PHRASES) {
    for (const match of input.matchAll(re)) {
      const start = match.index!
      const end = start + match[0].length
      if (consumed.some((c) => start < c.end && end > c.start)) continue
      const pattern = readRepeatPattern(read(match as RegExpExecArray))
      if (pattern) return { pattern, start, end }
    }
  }
  return findZhPatternPhrase(input, consumed)
}

/**
 * Extract recurrence from input text (docs/cross-app-semantics-v1.md section 5.2).
 * Patterns:
 * - set days: "every weekday", "every mon and thu", "every last working day", "every 2 months on the
 *   15th" (section 27); all of the phrase is consumed and returned as `phrase`
 * - "every N unit", "every unit"
 * - "every <weekday>" (full or short name): weekly; the weekday is returned as `weekday` so the caller can
 *   use it as the due date
 * - shorthand "daily", "weekly", "monthly", "yearly", "annually", "biweekly", "fortnightly",
 *   only when it is the last word of the remaining input ("Water plants daily"), so adjectives
 *   like "weekly standup" or "Daily review tomorrow" are left alone
 */
export function extractRecurrence(
  input: string,
  consumed: Array<{ start: number; end: number }>,
): { recurrence: ParsedRecurrence | null; tokens: ParsedToken[]; weekday?: WeekdayAnchor; phrase?: PatternPhrase } {
  const tokens: ParsedToken[] = []

  // The set days first: "every month on the 15th" is more than "every month".
  const phrase = findPatternPhrase(input, consumed)
  if (phrase) {
    const { pattern, start, end } = phrase
    const stored = storedPattern(pattern)
    const recurrence: ParsedRecurrence = {
      interval: pattern.every,
      unit: pattern.kind === 'weekly' ? 'week' : 'month',
      ...(stored ? { pattern: stored } : {}),
    }
    consumed.push({ start, end })
    tokens.push({ type: 'recurrence', start, end, value: recurrence, raw: input.slice(start, end) })
    return { recurrence, tokens, phrase }
  }

  // "every N unit" or "every unit"
  const everyRe = /(?:^|(?<=\s))every\s+(\d+\s+)?(days?|weeks?|months?|years?)(?=\s|$)/gi
  let match: RegExpExecArray | null
  while ((match = everyRe.exec(input)) !== null) {
    const start = match.index
    const end = start + match[0].length
    if (consumed.some((c) => start < c.end && end > c.start)) continue
    const interval = match[1] ? parseInt(match[1].trim(), 10) : 1
    const unit = UNIT_MAP[match[2].toLowerCase()]
    if (!unit) continue
    const recurrence: ParsedRecurrence = { interval, unit }
    consumed.push({ start, end })
    tokens.push({
      type: 'recurrence',
      start,
      end,
      value: recurrence,
      raw: match[0],
    })
    return { recurrence, tokens }
  }

  // "every monday", "every mon": weekly. Only the word "every" is consumed here.
  const weekdayRe = new RegExp(`(?:^|(?<=\\s))every(\\s+)(${WEEKDAY_WORDS})(?=\\s|$|[.,!?;)](?=\\s|$))`, 'gi')
  while ((match = weekdayRe.exec(input)) !== null) {
    const start = match.index
    const everyEnd = start + 'every'.length
    const weekdayStart = everyEnd + match[1].length
    const weekdayEnd = weekdayStart + match[2].length
    if (consumed.some((c) => start < c.end && weekdayEnd > c.start)) continue
    const recurrence: ParsedRecurrence = { interval: 1, unit: 'week' }
    consumed.push({ start, end: everyEnd })
    tokens.push({
      type: 'recurrence',
      start,
      end: everyEnd,
      value: recurrence,
      raw: input.slice(start, everyEnd),
    })
    return { recurrence, tokens, weekday: { start: weekdayStart, end: weekdayEnd } }
  }

  // Shorthand: "daily", "weekly", etc. Only the last word of what is left counts: when other
  // words follow it, it describes them ("weekly standup", "daily review tomorrow").
  const shorthandRe = /(?:^|(?<=\s))(daily|weekly|monthly|yearly|annually|biweekly|fortnightly)(?=\s|!|$)/gi
  while ((match = shorthandRe.exec(input)) !== null) {
    const start = match.index
    const end = start + match[0].length
    if (consumed.some((c) => start < c.end && end > c.start)) continue
    if (!isLastWord(input, end, consumed)) continue

    const word = match[1].toLowerCase()
    const recurrence = { ...SHORTHAND[word] }
    consumed.push({ start, end })
    tokens.push({
      type: 'recurrence',
      start,
      end,
      value: recurrence,
      raw: match[0],
    })
    return { recurrence, tokens }
  }

  // Chinese recurrence: 每周X (single weekday anchor), 每N天/周/个月/年, 每天/每周/每两周/每月/每年.
  // Intentionally excludes 每日 to avoid false positives in compound nouns like 每日坚果.
  if (/[\u4E00-\u9FFF]/.test(input)) {
    const zhWeekdayRe = /每((?:周|星期|礼拜)[一二三四五六日天])/g
    while ((match = zhWeekdayRe.exec(input)) !== null) {
      const start = match.index
      const everyEnd = start + 1
      const weekdayStart = everyEnd
      const weekdayEnd = start + match[0].length
      if (consumed.some((c) => start < c.end && weekdayEnd > c.start)) continue
      const recurrence: ParsedRecurrence = { interval: 1, unit: 'week' }
      consumed.push({ start, end: everyEnd })
      tokens.push({
        type: 'recurrence',
        start,
        end: everyEnd,
        value: recurrence,
        raw: input.slice(start, everyEnd),
      })
      return { recurrence, tokens, weekday: { start: weekdayStart, end: weekdayEnd } }
    }

    const zhEveryRe = /每(?:隔一(天|周|星期|礼拜|个月|月|年)|(\d+|一|二|两|三|四|五|六|七|八|九|十)(天|周|个?星期|个?礼拜|个月|年)|(天|周|星期|礼拜|个月|月|年))/g
    while ((match = zhEveryRe.exec(input)) !== null) {
      const start = match.index
      const end = start + match[0].length
      if (consumed.some((c) => start < c.end && end > c.start)) continue
      let interval: number
      let unitRaw: string
      if (match[1]) {
        interval = 2
        unitRaw = match[1]
      } else if (match[2] && match[3]) {
        interval = /^\d+$/.test(match[2]) ? Number(match[2]) : (ZH_NUM_MAP[match[2]] ?? 0)
        unitRaw = match[3]
      } else {
        interval = 1
        unitRaw = match[4]
      }
      if (interval < 1) continue
      const unit = ZH_UNIT_MAP[unitRaw]
      if (!unit) continue
      const recurrence: ParsedRecurrence = { interval, unit }
      consumed.push({ start, end })
      tokens.push({
        type: 'recurrence',
        start,
        end,
        value: recurrence,
        raw: match[0],
      })
      return { recurrence, tokens }
    }
  }

  return { recurrence: null, tokens }
}

/**
 * True when nothing but consumed text, whitespace and a lone `!` (the today shortcut) follows
 * `end`: the word at `end` is the last word of the input as it is left after labels, projects
 * and priority were taken out.
 */
function isLastWord(
  input: string,
  end: number,
  consumed: Array<{ start: number; end: number }>,
): boolean {
  let rest = ''
  for (let i = end; i < input.length; i++) {
    if (!consumed.some((c) => i >= c.start && i < c.end)) rest += input[i]
  }
  return /^\s*!?\s*$/.test(rest)
}
