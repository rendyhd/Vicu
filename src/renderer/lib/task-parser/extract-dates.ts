import * as chrono from 'chrono-node'
import { inNextWeek, nextWeekDay, startOfLocalDay, toLocalDate } from '../due-dates'
import { getWeekStart, type WeekStart } from '../../../shared/week-start'
import { eveningTime, getTimesOfDay, isReadableTimeName, type TimeOfDay } from '../../../shared/when-choices'
import type { ParsedToken } from './types'
import { extractZhDatePhrases, type ZhDatePhrase } from './zh-dates'

/**
 * Date extraction for the quick-add parser. Implements section 5.1 of
 * docs/cross-app-semantics-v1.md (the corpus in test-fixtures/nlp-corpus-v1.json is the test).
 * chrono-node does the parsing; this file adds the rules chrono does not have:
 *
 * - a date phrase is made of whole words: "Monday's", "(tomorrow)" and "Friday/Saturday" are not
 *   dates;
 * - a short weekday name ("mon") only counts after on/next/this/by/due/every, before a time or
 *   "this week" or "next week", or as the last word (not "in the sun" or "fri to sun");
 * - a weekday directly followed by another date is a word of the title ("call Ana about Saturday
 *   tomorrow"), where chrono would merge the two into one date;
 * - text another extractor took splits a date phrase: "call tomorrow @home 3pm" is due tomorrow
 *   and keeps "3pm" in the title, where chrono would read across the label;
 * - there are no ranges: "trip friday to sunday" is due Friday and keeps "to sunday", and a range
 *   written as one word ("3-5pm") is not a date;
 * - "weekend" and "weekday" are words, not dates (chrono reads them as Saturday and the next
 *   working day);
 * - phrases about the past ("yesterday", "last friday", "2 days ago") are not dates;
 * - "next week" is the Monday of next week;
 * - the connectors on/by/due (and `at` before a time) are removed together with the date;
 * - slash dates follow the locale's day/month order;
 * - "now" is never a date;
 * - a date-only phrase is judged against the start of the day, so "tuesday" typed on a Tuesday
 *   afternoon is today and not next week (chrono would compare it with the current time);
 * - a day and month that are today stay today when the time typed with them has passed ("oct 7 at
 *   9am" at 10:30 on 7 October), instead of moving to next year;
 * - an amount of time is a date only right after `in` (chrono also reads "call 30m", "rest 3 days",
 *   "for 3 months" and "plan the week" as that long from now); sections 5.1 and 5.4;
 * - the times of day are the account's (section 5.6): a name after a date is its time ("tomorrow
 *   morning"), `at <name>` is a time, `this <name>` and `tonight` are today at that time, and a name
 *   on its own is a word of the title. chrono's own words (morning, noon, tonight, midnight, ...)
 *   are never read.
 */

const WORD_CHAR = '\\p{L}\\p{M}\\p{N}_'
const WORD_START = `(?<![${WORD_CHAR}])`
const WORD_END = `(?![${WORD_CHAR}])`

/** A weekday phrase that means the following week: "next friday", "on next fri", "friday next week". */
const NEXT_WEEKDAY_RE = new RegExp(`^(?:on\\s+)?next${WORD_END}|${WORD_START}next\\s+week${WORD_END}`, 'iu')
const STARTS_WITH_TIME_RE = new RegExp(`^(?:\\d|(?:noon|midnight)${WORD_END})`, 'iu')
const NEXT_WEEK_PREFIX_RE = new RegExp(`^next\\s+week${WORD_END}`, 'iu')
const TONIGHT_RE = new RegExp(`${WORD_START}tonight${WORD_END}`, 'giu')
const PHRASE_TRAIL_RE = new RegExp(`(?:(?<=${WORD_START}(?:mon|tues?|wed|thu(?:rs?)?|fri|sat|sun))\\.)?\\s*[,)）]?\\s*$`, 'iu')
const ON_PREFIX_RE = new RegExp(`^on${WORD_END}`, 'iu')
const THE_PREFIX_RE = new RegExp(`^the${WORD_END}`, 'iu')
// chrono-node uses ASCII \W/\b boundaries, so a non-Latin word glued to an English word
// ("Планlast friday", "friday last weekвстреча") would make chrono match "last friday" /
// "friday last week" as one span and drop the whole phrase in isWholeWords. Replacing each
// non-ASCII letter, combining mark or digit with `_` (matching JS \w, never forming an English
// date word, preserving UTF-16 indices) makes chrono respect Unicode word boundaries.
const NON_ASCII_WORD_RE = /(?![\x00-\x7F])[\p{L}\p{M}\p{N}]/gu

function maskNonAsciiWordChars(text: string): string {
  return text.replace(NON_ASCII_WORD_RE, (ch) => '_'.repeat(ch.length))
}

export interface ExtractDateOptions {
  /** "Now" for relative phrases. Defaults to the current time. */
  reference?: Date
  /** BCP 47 locale deciding the order of slash dates ("5/11"). Defaults to the system locale. */
  locale?: string
  /** Ignore results that only name a time ("10am"): used to look for a date elsewhere. */
  skipTimeOnly?: boolean
  /** Take the result that overlaps this region (the weekday of "every monday") before any other. */
  prefer?: { start: number; end: number }
  /** Words read as if they were not there: they are no date and do not split one (`for 30m`). */
  hidden?: Array<{ start: number; end: number }>
  /**
   * Also read an amount of time without `in` ("3 days") as a date. For the When field, where typed
   * text is nothing but a date; in a task's text those words are the title (section 5.1).
   */
  bareAmounts?: boolean
  /** The day weeks start on: which week `next week` and `next friday` mean (section 2.1). Defaults to the account's. */
  weekStart?: WeekStart
  /** The account's times of day: their names are time words (section 5.6). Defaults to the account's. */
  timesOfDay?: readonly TimeOfDay[]
}

/** The locale of the running app: the renderer's, falling back to en-US (tests, main process). */
export function systemLocale(): string {
  try {
    if (typeof navigator !== 'undefined' && navigator.language) return navigator.language
  } catch {
    // fall through
  }
  return 'en-US'
}

/**
 * True when slash dates in this locale are day/month ("15/10"), false when month/day.
 * Decided from the locale's own short date format, so year-first locales (ja, sv, hu) count as
 * month/day for the part after the year. An unknown locale tag falls back to month/day.
 */
export function isDayFirstLocale(locale: string = systemLocale()): boolean {
  const cached = dayFirstByLocale.get(locale)
  if (cached !== undefined) return cached
  let dayFirst = false
  try {
    const parts = new Intl.DateTimeFormat(locale, { year: 'numeric', month: 'numeric', day: 'numeric' })
      .formatToParts(new Date(2000, 10, 25))
    const types = parts.map((part) => part.type)
    dayFirst = types.indexOf('day') < types.indexOf('month')
  } catch {
    // unknown locale tag: month/day
  }
  dayFirstByLocale.set(locale, dayFirst)
  return dayFirst
}

const dayFirstByLocale = new Map<string, boolean>()

/**
 * Extract a date from input text using chrono-node.
 * Returns the parsed date, whether the text named a time of day (`hasTime`, chrono's
 * `start.isCertain('hour')`), and token position info. Without a time the time of `dueDate`
 * is whatever chrono implied and must not be used (see `parsedDue` in ../due-dates).
 */
export function extractDate(
  input: string,
  consumed: Array<{ start: number; end: number }>,
  options: ExtractDateOptions = {},
): { dueDate: Date | null; hasTime: boolean; tokens: ParsedToken[] } {
  const tokens: ParsedToken[] = []
  const none = { dueDate: null, hasTime: false, tokens }

  const reference = options.reference ?? new Date()
  const chronoOptions = { forwardDate: true }

  // Consumed regions become spaces, and words that are not dates (short weekday names that do not
  // count, "weekend", phrases about the past) become spaces too, so every index still points
  // into the input.
  const timesOfDay = options.timesOfDay ?? getTimesOfDay()
  const readable = maskPastPhrases(maskWeekendWords(buildWorkingText(input, [...consumed, ...(options.hidden ?? [])])))
  // What is left for the title, `for 30m` and "yesterday" included, says which word is the last one.
  const working = maskShortWeekdays(readable, buildWorkingText(input, consumed), timesOfDay, options.prefer)
  // chrono reads a copy in which consumed text and range words are marks instead: a date phrase
  // never continues across text another extractor took ("tomorrow @home 3pm"), and "friday to
  // sunday" is two dates, not a range.
  // The times of day (section 5.6) are read here, not by chrono: chrono sees its own time words and
  // the names as marks, so "tomorrow noon" is no date at noon unless Noon is a time of day.
  const names = findTimeNames(working, consumed, timesOfDay)
  const timeWords = [...names, ...findCasualTimeWords(working)]
  const marked = markRangeWords(markRegions(working, [...consumed, ...timeWords]))
  const chronoText = maskNonAsciiWordChars(options.bareAmounts ? marked : markBareAmounts(marked))
  const parser = chronoFor(isDayFirstLocale(options.locale ?? systemLocale()), working)

  const results = parser.parse(chronoText, reference, chronoOptions)

  const weekStart = options.weekStart ?? getWeekStart()
  // Use the first phrase that isn't a standalone "now": chrono treats "now" as the current
  // time, but a casual "do this now" must not get a due date.
  const phrases = timePhrases(results.filter((r) => r.text.trim().toLowerCase() !== 'now'), names, working)
  const remaining = buildWorkingText(input, consumed)
  const zhPhrases = extractZhDatePhrases(working, remaining, consumed, {
    reference,
    weekStart,
    timesOfDay,
    prefer: options.prefer,
  })

  type Candidate =
    | { kind: 'en'; start: number; end: number; phrase: TimePhrase }
    | { kind: 'zh'; start: number; end: number; phrase: ZhDatePhrase }

  const enUsable = (p: TimePhrase): boolean => {
    if (!p.result && p.name?.kind === 'bare') return false
    if (!options.skipTimeOnly) return true
    return p.result ? !namesNoDate(p.result.start) || p.name !== undefined : p.name?.kind !== 'at'
  }
  const zhUsable = (p: ZhDatePhrase): boolean => !options.skipTimeOnly || p.namesDate

  const candidates: Candidate[] = [
    ...phrases.filter(enUsable).map((phrase): Candidate => ({ kind: 'en', start: phrase.start, end: phrase.end, phrase })),
    ...zhPhrases.filter(zhUsable).map((phrase): Candidate => ({ kind: 'zh', start: phrase.start, end: phrase.end, phrase })),
  ].sort((a, b) => a.start - b.start || b.end - a.end)

  const prefer = options.prefer
  const picked =
    (prefer && candidates.find((c) => c.start < prefer.end && c.end > prefer.start)) ||
    candidates[0]
  if (!picked) return none

  if (picked.kind === 'zh') {
    const { start, end, dueDate, hasTime } = picked.phrase
    if (consumed.some((c) => start < c.end && end > c.start)) return none
    for (const piece of withoutHidden({ start, end }, options.hidden ?? [], input)) {
      consumed.push(piece)
      tokens.push({
        type: 'date',
        start: piece.start,
        end: piece.end,
        value: dueDate,
        raw: input.slice(piece.start, piece.end),
      })
    }
    return { dueDate, hasTime, tokens }
  }

  const chosen = picked.phrase
  let dueDate: Date
  let hasTime: boolean
  const result = chosen.result
  if (result) {
    const read = dateOfResult(result, parser, chronoText, reference, weekStart)
    dueDate = read.dueDate
    hasTime = read.hasTime
    if (chosen.name) {
      // A date and a time of day's name: that day at that time. A bare or `this` weekday that is
      // today moves to next week when the time has passed, as "friday 9am" does.
      dueDate = atClock(dueDate, chosen.name.time)
      hasTime = true
      if (result.start.isCertain('weekday') && !result.start.isCertain('day') && !NEXT_WEEKDAY_RE.test(result.text) && dueDate < reference && sameDay(dueDate, reference)) {
        dueDate = new Date(dueDate.getFullYear(), dueDate.getMonth(), dueDate.getDate() + 7, dueDate.getHours(), dueDate.getMinutes(), 0, 0)
      }
    }
  } else {
    // `this <name>` and `tonight` are today at that time, passed or not; `at <name>` alone is the
    // next time the clock shows it, as "at 3pm" is.
    const name = chosen.name!
    dueDate = atClock(reference, name.time)
    hasTime = true
    if (name.kind === 'at' && dueDate <= reference) {
      dueDate = new Date(dueDate.getFullYear(), dueDate.getMonth(), dueDate.getDate() + 1, dueDate.getHours(), dueDate.getMinutes(), 0, 0)
    }
  }

  const span = chosen
  let start = span.start
  const end = span.end

  // Connector words directly before the date go with it: "report by friday", "taxes due tomorrow",
  // and `at` with a time ("call at 9am"). Only after a space, as on Android ("Meet (on friday)"
  // keeps "(on"), and never across text another extractor took ("pay rent by @money friday"
  // keeps "by").
  const startsWithTime = !chosen.name && hasTime && STARTS_WITH_TIME_RE.test(working.slice(start, end))
  const connectors = startsWithTime ? 'on|by|due|at' : 'on|by|due'
  const connectorMatch = new RegExp(`(?:^|\\s)((?:(?:${connectors})\\s+)+)$`, 'i').exec(working.slice(0, start))
  if (connectorMatch) {
    const extended = start - connectorMatch[1].length
    if (!consumed.some((c) => extended < c.end && end > c.start)) start = extended
  }

  // Verify the matched region doesn't overlap with already-consumed regions
  if (consumed.some((c) => start < c.end && end > c.start)) return none

  // Hidden words inside the phrase ("tomorrow for 1h at 9am") are not part of it, so it can be two
  // pieces: tokens never overlap, and the words are the title's unless the caller takes them.
  for (const piece of withoutHidden({ start, end }, options.hidden ?? [], input)) {
    consumed.push(piece)
    tokens.push({
      type: 'date',
      start: piece.start,
      end: piece.end,
      value: dueDate,
      raw: input.slice(piece.start, piece.end),
    })
  }

  return { dueDate, hasTime, tokens }
}

/** The date a chrono result names, with the contract's rules over chrono's (section 5.1). */
function dateOfResult(
  result: chrono.ParsedResult,
  parser: chrono.Chrono,
  chronoText: string,
  reference: Date,
  weekStart: WeekStart,
): { dueDate: Date; hasTime: boolean } {
  const chronoOptions = { forwardDate: true }
  const hasTime = result.start.isCertain('hour')
  let dueDate = result.start.date()

  // A date-only phrase is judged against noon of today: chrono compares its implied time of day
  // (12:00) with the clock, which would move "tuesday" or "oct 6" typed after noon on that day
  // to next week / next year. Same match, different reference.
  if (!hasTime) {
    const noon = new Date(reference.getFullYear(), reference.getMonth(), reference.getDate(), 12, 0, 0, 0)
    const again = parser
      .parse(chronoText, noon, chronoOptions)
      .find((r) => r.index === result.index && r.text === result.text)
    if (again) dueDate = again.start.date()
  }

  // "oct 7 at 9am" typed at 10:30 on 7 October: forwardDate sees 09:00 behind the clock and moves
  // the date to next year. The day and month are certain and the year is not, so a date that is
  // today stays today (its time is simply in the past); only an earlier day rolls to next year.
  if (
    result.start.isCertain('day') &&
    result.start.isCertain('month') &&
    !result.start.isCertain('year') &&
    result.start.get('day') === reference.getDate() &&
    result.start.get('month') === reference.getMonth() + 1 &&
    dueDate.getFullYear() !== reference.getFullYear()
  ) {
    dueDate = new Date(
      reference.getFullYear(), reference.getMonth(), reference.getDate(),
      dueDate.getHours(), dueDate.getMinutes(), dueDate.getSeconds(), 0,
    )
  }

  // "next week" is the Monday in the following week (chrono says "in 7 days").
  if (NEXT_WEEK_PREFIX_RE.test(result.text) && !result.start.isCertain('weekday')) {
    const [y, m, d] = nextWeekDay(toLocalDate(reference), weekStart).split('-').map(Number)
    dueDate = new Date(y, m - 1, d, dueDate.getHours(), dueDate.getMinutes(), dueDate.getSeconds(), 0)
  }

  // "next friday" and "friday next week" are that weekday in the following week. chrono counts
  // Monday weeks, which is the contract's rule for a Monday week start; any other week start
  // (section 2.1) is counted here.
  if (weekStart !== 'monday' && result.start.isCertain('weekday') && NEXT_WEEKDAY_RE.test(result.text)) {
    const weekday = result.start.get('weekday')
    if (typeof weekday === 'number') {
      const [y, m, d] = inNextWeek(toLocalDate(reference), weekday === 0 ? 7 : weekday, weekStart).split('-').map(Number)
      dueDate = new Date(y, m - 1, d, dueDate.getHours(), dueDate.getMinutes(), dueDate.getSeconds(), 0)
    }
  }

  return { dueDate, hasTime }
}

// --- Times of day (section 5.6) -----------------------------------------------------------------

/** A time of day's name in the text: bare ("morning"), after `at`, after `this`, or `tonight`. */
interface TimeName {
  start: number
  end: number
  kind: 'bare' | 'at' | 'this' | 'tonight'
  /** "HH:mm". */
  time: string
}

/** A date phrase: a chrono result, a time of day's name, or a result and the name with it. */
interface TimePhrase {
  start: number
  end: number
  result?: chrono.ParsedResult
  name?: TimeName
}

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** The pattern of a time of day's name ("Morning", "After work"). */
const wordsOf = (name: string) => name.split(' ').map(escapeRegExp).join('\\s+')

/**
 * The names of the times of day in `working`, longest names first where two overlap, and `tonight`
 * while there is an evening time. Text another extractor took is never part of one.
 */
function findTimeNames(working: string, consumed: ReadonlyArray<{ start: number; end: number }>, times: readonly TimeOfDay[]): TimeName[] {
  const found: TimeName[] = []
  const readable = times.filter((t) => isReadableTimeName(t.name)).sort((a, b) => b.name.length - a.name.length)
  for (const { name, time } of readable) {
    const re = new RegExp(`${WORD_START}(?:(at|this)\\s+)?${wordsOf(name)}${WORD_END}`, 'giu')
    for (const m of working.matchAll(re)) {
      const kind = (m[1]?.toLowerCase() as 'at' | 'this' | undefined) ?? 'bare'
      found.push({ start: m.index!, end: m.index! + m[0].length, kind, time })
    }
  }
  const evening = eveningTime(times)
  if (evening) {
    for (const m of working.matchAll(TONIGHT_RE)) found.push({ start: m.index!, end: m.index! + m[0].length, kind: 'tonight', time: evening })
  }
  // Left to right; where two overlap the earlier (then the longer) one wins.
  found.sort((a, b) => a.start - b.start || b.end - a.end)
  const kept: TimeName[] = []
  for (const name of found) {
    if (consumed.some((c) => name.start < c.end && name.end > c.start)) continue
    const last = kept[kept.length - 1]
    if (last && name.start < last.end) continue
    kept.push(name)
  }
  return kept
}

// chrono's own time words: no date and no time in the contract unless a time of day is so named.
const CASUAL_TIME_RE = new RegExp(`${WORD_START}(?:morning|afternoon|evening|night|tonight|noon|midday|midnight)${WORD_END}`, 'giu')

function findCasualTimeWords(working: string): Array<{ start: number; end: number }> {
  return [...working.matchAll(CASUAL_TIME_RE)].map((m) => ({ start: m.index!, end: m.index! + m[0].length }))
}

/**
 * The phrases in text order: a date with a name right after it ("tomorrow morning", "friday at
 * noon") is one phrase, as is `at <name>` right before a date ("at noon tomorrow"). A date that
 * already has a time keeps it, and its name is a word of the title.
 */
function timePhrases(results: chrono.ParsedResult[], names: TimeName[], working: string): TimePhrase[] {
  const items: TimePhrase[] = [
    ...results.map((result) => ({ ...phraseSpan(result), result })),
    ...names.map((name) => ({ start: name.start, end: name.end, name })),
  ].sort((a, b) => a.start - b.start)
  const phrases: TimePhrase[] = []
  for (let i = 0; i < items.length; i++) {
    const item = items[i]
    const next = items[i + 1]
    const takesTime = (r: chrono.ParsedResult) => !namesNoDate(r.start) && !r.start.isCertain('hour')
    if (next && item.result && next.name && (next.name.kind === 'bare' || next.name.kind === 'at') && takesTime(item.result) && /^[\s,]*$/.test(working.slice(item.end, next.start))) {
      phrases.push({ start: item.start, end: next.end, result: item.result, name: next.name })
      i++
    } else if (next && item.name?.kind === 'at' && next.result && takesTime(next.result) && /^[\s,]*(?:on[\s,]+)?$/i.test(working.slice(item.end, next.start))) {
      phrases.push({ start: item.start, end: next.end, result: next.result, name: item.name })
      i++
    } else {
      phrases.push(item)
    }
  }
  return phrases
}

/** `day`'s local date at the clock time "HH:mm". */
function atClock(day: Date, time: string): Date {
  return new Date(day.getFullYear(), day.getMonth(), day.getDate(), Number(time.slice(0, 2)), Number(time.slice(3, 5)), 0, 0)
}

function sameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()
}

/** `span` without the hidden regions and the spaces next to them. */
function withoutHidden(
  span: { start: number; end: number },
  hidden: ReadonlyArray<{ start: number; end: number }>,
  input: string,
): Array<{ start: number; end: number }> {
  const pieces: Array<{ start: number; end: number }> = []
  let from = span.start
  const add = (to: number): void => {
    let end = to
    while (end > from && /\s/.test(input[end - 1])) end--
    if (end > from) pieces.push({ start: from, end })
  }
  for (const region of [...hidden].sort((a, b) => a.start - b.start)) {
    if (region.end <= from || region.start >= span.end) continue
    add(region.start)
    from = region.end
    while (from < span.end && /\s/.test(input[from])) from++
  }
  add(span.end)
  return pieces
}

/**
 * chrono's casual English parser (day/month order for day-first locales) with the contract's
 * rules in front of chrono's own refiners, so they apply before chrono merges anything.
 * `working` is the text with consumed regions as spaces, for the word-boundary checks.
 */
function chronoFor(dayFirst: boolean, working: string): chrono.Chrono {
  const parser = (dayFirst ? chrono.en.GB : chrono.en.casual).clone()
  parser.refiners.unshift({
    refine: (context, results) => {
      // A range chrono finds inside one match ("3-5pm", "oct 10-12") is glued into one word, so it
      // is not a phrase; ranges with spaces never reach chrono (markRangeWords). The overlaps go
      // first, as in chrono: when the longest match is not a phrase, the shorter ones inside it do
      // not count either ("3-5 pm" is not 3 May).
      const phrases = longestMatches(results).filter((result) => !result.end && isWholeWords(result, working))
      return phrases.filter((result) => !isWeekdayBeforeAnotherDate(result, phrases, context.text))
    },
  })
  return parser
}

/** chrono's own overlap rule (OverlapRemovalRefiner): of two overlapping matches the longer stays. */
function longestMatches(results: chrono.ParsingResult[]): chrono.ParsingResult[] {
  const kept: chrono.ParsingResult[] = []
  for (const result of results) {
    const last = kept[kept.length - 1]
    if (!last || result.index >= last.index + last.text.length) kept.push(result)
    else if (result.text.length > last.text.length) kept[kept.length - 1] = result
  }
  return kept
}

/**
 * A date phrase is made of whole words, as on Android: it starts at the start of the text or after
 * a space, and ends at a space, the end, or `. , ! ? ; )`. chrono also takes "Monday's",
 * "tomorrow-ish", "Friday/Saturday" and "(tomorrow)", which are not dates.
 */
function isWholeWords(result: chrono.ParsingResult, working: string): boolean {
  const { start, end } = phraseSpan(result)
  const before = start > 0 ? working[start - 1] : ' '
  const after = end < working.length ? working[end] : ' '
  return /\s/.test(before) && /[\s.,!?;)]/.test(after)
}

/**
 * The phrase in a chrono result, without what chrono takes around it: the "(" or "," it allows
 * around a weekday ("Ana, friday,") and the on/at/from it starts a match with. `extractDate` adds
 * a connector back when a space is before it, as Android does ("Meet (on friday)" keeps "(on");
 * "from" is not a connector and stays in the title. The full stop chrono takes with a short weekday
 * ("call mom fri.") is punctuation, as it is after a full name.
 */
function phraseSpan(result: { index: number; text: string }): { start: number; end: number } {
  const lead = /^(?:[,(（]\s*)?(?:(?:on|at|from)\s+)?/i.exec(result.text)?.[0].length ?? 0
  const trail = PHRASE_TRAIL_RE.exec(result.text.slice(lead))?.[0].length ?? 0
  return { start: result.index + lead, end: result.index + result.text.length - trail }
}

/**
 * chrono merges a weekday into the date right after it: "Saturday tomorrow" becomes tomorrow and
 * takes both words. In the contract that weekday is a word of the title ("Call Ana about Saturday
 * tomorrow at 3pm" is due tomorrow at 15:00, titled "Call Ana about Saturday"), so it is dropped
 * before chrono's refiners can merge it. Only spaces or a comma may be between the two (consumed
 * text is a mark in `text`, so it counts as a word, as on Android), and a time is not another date
 * ("wed 3pm" stays Wednesday at 15:00). "friday next week" is one phrase and is not affected.
 */
function isWeekdayBeforeAnotherDate(result: chrono.ParsingResult, results: chrono.ParsingResult[], text: string): boolean {
  if (!result.start.isOnlyWeekdayComponent()) return false
  const end = result.index + result.text.length
  // The results do not overlap and are in text order, so the next one is the one chrono would merge.
  const next = results.find((r) => r.index >= end)
  if (!next || !namesAnotherDate(next)) return false
  // chrono starts a weekday or "15 jan" with the connector when there is one ("Friday on
  // Monday"): that is a word between the two.
  if (ON_PREFIX_RE.test(next.text)) return false
  return /^[\s,]*$/.test(text.slice(end, next.index))
}

/**
 * A result that names a day or a moment: a date, a weekday, "next month", "in 2 hours". Not a
 * time of day on its own ("3pm") and not "now".
 */
function namesAnotherDate(result: chrono.ParsingResult): boolean {
  if (result.text.trim().toLowerCase() === 'now') return false
  const start = result.start
  return start.isCertain('day') || start.isOnlyWeekdayComponent() || start.tags().has('result/relativeDate')
}

/** A parse result that only names a time of day ("10am"): no weekday, day, month or year. */
function namesNoDate(components: { isCertain(component: 'weekday' | 'day' | 'month' | 'year'): boolean }): boolean {
  return !(
    components.isCertain('weekday') ||
    components.isCertain('day') ||
    components.isCertain('month') ||
    components.isCertain('year')
  )
}

// chrono reads "weekend" as Saturday and "weekday" as the next working day. Neither is a date in
// the contract: "Plan the weekend" has no date and keeps its title.
const WEEKEND_WORD_RE = new RegExp(`${WORD_START}week(?:end|day)${WORD_END}`, 'giu')

function maskWeekendWords(text: string): string {
  return text.replace(WEEKEND_WORD_RE, (word) => ' '.repeat(word.length))
}

// Phrases about the past are not due dates and stay in the title: "Review notes from last
// friday", "Notes from yesterday", "Sent 2 days ago". These are the past forms chrono reads, with
// its own amounts and units (NUMBER_PATTERN and TIME_UNIT_DICTIONARY in its English constants).
export const WEEKDAY_WORDS = 'monday|tuesday|wednesday|thursday|friday|saturday|sunday|mon|tues?|wed|thu(?:rs?)?|fri|sat|sun'
const AMOUNT =
  `(?:\\d+(?:\\.\\d+)?|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|half(?:\\s*an?)?|an?${WORD_END}(?:\\s*few)?|few|several|the|(?:a\\s*)?couple(?:\\s*of)?)`
const UNIT = '(?:s|sec|seconds?|m|mins?|minutes?|h|hrs?|hours?|d|days?|w|weeks?|mo|mon|mos|months?|qtr|quarters?|y|yr|years?)'
const AMOUNT_OF_TIME = `${AMOUNT}\\s*${UNIT}`
const PAST_PHRASE_RE = new RegExp(
  [
    `${WORD_START}yesterday${WORD_END}`,
    `${WORD_START}last\\s*night${WORD_END}`,
    `${WORD_START}(?:last|past)\\s*(?:${WEEKDAY_WORDS})${WORD_END}`,
    `${WORD_START}(?:${WEEKDAY_WORDS})\\s+(?:last|past)\\s*week${WORD_END}`,
    `${WORD_START}(?:last|past)\\s*(?:${AMOUNT}\\s*)?${UNIT}${WORD_END}`,
    `(?<!\\S)-\\s*${AMOUNT_OF_TIME}${WORD_END}`,
    `${WORD_START}${AMOUNT_OF_TIME}(?:\\s*,?\\s*(?:and\\s+)?${AMOUNT_OF_TIME})*\\s*(?:ago|before|earlier)${WORD_END}`,
  ].join('|'),
  'giu',
)

function maskPastPhrases(text: string): string {
  return text.replace(PAST_PHRASE_RE, (phrase) => phrase.replace(/\S/g, ' '))
}

// What chrono sees in place of consumed text and range words: not a space, not part of a word, and
// not a character any chrono pattern joins two parts with.
const MARK = '\u0000'

function markRegions(text: string, regions: Array<{ start: number; end: number }>): string {
  const chars = text.split('')
  for (const r of regions) {
    for (let i = r.start; i < r.end && i < chars.length; i++) chars[i] = MARK
  }
  return chars.join('')
}

// chrono reads "friday to sunday", "oct 10 - oct 12" and "3pm until 5pm" as one range. The
// contract has no ranges: the first date counts and the rest stays in the title.
const RANGE_WORD_RE = /(?<=^|\s)(?:to|until|through|till|[-–~〜])(?=\s|$)/gi

function markRangeWords(text: string): string {
  return text.replace(RANGE_WORD_RE, (word) => MARK.repeat(word.length))
}

// chrono reads an amount of time as that long from now, in its own amounts and units, whatever is
// around it: "call 30m", "rest 3 days", "for an hour", "plan the week", "within 3 days", "3 days from
// now". In the contract an amount is a date only right after `in` (section 5.1). Android has no other
// pattern, so to it these are plain words, which keep two date phrases apart: a mark, not a space.
// `for` phrases the contract names ("for 30m", "for 3 days") are already blanked (`hidden`). "The"
// is no amount even after `in` ("in the week"), and "the day after tomorrow" is a day, not an amount.
const AMOUNT_RE = new RegExp(`(?<![${WORD_CHAR}:./-])${AMOUNT_OF_TIME}(?:\\s*,?\\s*(?:and\\s+)?${AMOUNT_OF_TIME})*${WORD_END}(?!\\s+after\\s+tomorrow${WORD_END})`, 'giu')
const IN_BEFORE_RE = /(?:^|\s)in\s+$/i

function markBareAmounts(text: string): string {
  return text.replace(AMOUNT_RE, (phrase: string, offset: number) =>
    IN_BEFORE_RE.test(text.slice(0, offset)) && !THE_PREFIX_RE.test(phrase) ? phrase : MARK.repeat(phrase.length))
}

// The short weekday names chrono knows.
const SHORT_WEEKDAY_RE = new RegExp(`${WORD_START}(?:mon|tue|tues|wed|thu|thur|thurs|fri|sat|sun)${WORD_END}`, 'giu')
const BEFORE_SHORT_WEEKDAY_RE = /(?:^|\s)(?:on|next|this|by|due|every)\s+$/i
const WEEK_AFTER_RE = /^\s+(?:this|next)\s+week(?=\s|$|[!?.,;)])/i
const NOTHING_AFTER_RE = /^[\s.,!?;)]*$/
// "Sit in the sun", "Open sat and sun", "Trip fri to sun": the last word is no date after these.
const NOT_LAST_WORD_AFTER_RE = /(?:^|\s)(?:the|and|or|&|to|until|till|through|[-\u2013~\u301C])\s+$/i
const MERIDIEM = 'am|pm|[ap]\\.m\\.|[ap]\\.m(?!\\.)'
const TIME_AFTER_RE = new RegExp(
  `^\\s*(?:at\\s+)?(?:\\d{1,2}:\\d{2}(?:\\s*(?:${MERIDIEM}))?|\\d{1,2}\\s*(?:${MERIDIEM}))(?=\\s|$|[!?.,;)])`,
  'i',
)

/**
 * "sun cream", "we sat on" and "wed anniversary" are not dates. A short name only counts after
 * on/next/this/by/due/every, before a time ("mon 9am"), "this week" or "next week", or as the
 * last word of `remaining`, what is left for the title ("Call mom mon"); every other one is blanked out.
 * `ofEvery` is the weekday of "every fri", whose "every" is taken out of the text by now.
 * Full weekday names are never touched.
 */
function maskShortWeekdays(
  text: string,
  remaining: string,
  timesOfDay: readonly TimeOfDay[],
  ofEvery?: { start: number; end: number },
): string {
  const names = timesOfDay.filter((t) => isReadableTimeName(t.name)).map((t) => wordsOf(t.name))
  const nameAfter = names.length > 0 ? new RegExp(`^\\s+(?:at\\s+)?(?:${names.join('|')})${WORD_END}`, 'iu') : null
  return text.replace(SHORT_WEEKDAY_RE, (word, offset: number) => {
    const end = offset + word.length
    if (ofEvery && offset < ofEvery.end && end > ofEvery.start) return word
    const after = text.slice(end)
    if (BEFORE_SHORT_WEEKDAY_RE.test(text.slice(0, offset)) || TIME_AFTER_RE.test(after) || WEEK_AFTER_RE.test(after)) return word
    if (nameAfter?.test(after)) return word
    if (NOTHING_AFTER_RE.test(remaining.slice(end)) && !NOT_LAST_WORD_AFTER_RE.test(remaining.slice(0, offset))) return word
    return ' '.repeat(word.length)
  })
}

/**
 * Extract the `!` → today shortcut. This is independent of the NLP parser
 * and always runs (even when parser is disabled).
 *
 * Matches:
 * - Trailing `!` (with optional preceding whitespace): "call dentist !" or "call dentist!"
 * - Leading `!` (with optional following whitespace): "! call dentist" or "!call dentist"
 *   BUT NOT when followed by a priority token like `!1`, `!urgent`, `!high`, `!medium`, `!low`
 * - Standalone `!`
 *
 * A `!` inside the text ("Hello! world") is not a date. This is the one `!` rule of every entry
 * point (composer, task title editor, Quick Entry); callers do not look for `!` themselves.
 */
export function extractBangToday(
  input: string,
  reference: Date = new Date(),
): {
  title: string
  dueDate: Date | null
} {
  const trimmed = input.trim()

  // The result is a date-only value: callers build the due date with `dueToday()` /
  // `parsedDue(date, false)`, so only the local calendar day of `dueDate` matters.
  const today = startOfLocalDay(reference)

  // Standalone `!` or full-width `！`
  if (trimmed === '!' || trimmed === '！') {
    return { title: '', dueDate: today }
  }

  // Match trailing `!` or `！` at end of string (not `!word` or `!digit`)
  const trailingRe = /^(.+?)\s*[!！]$/
  const trailingMatch = trailingRe.exec(trimmed)
  if (trailingMatch) {
    return { title: trailingMatch[1].trim(), dueDate: today }
  }

  // Match leading `!` or `！` at start of string, but NOT if followed by a priority token
  // Priority tokens: !1-!4, !urgent, !high, !medium, !low, !紧急, !高, !中, !低
  const leadingRe = /^[!！]\s*(.+)$/
  const leadingMatch = leadingRe.exec(trimmed)
  if (leadingMatch) {
    // Check that the text after `!` doesn't start with a priority token
    const rest = leadingMatch[1]
    if (
      !/^[1-4](?:[\s.,!?;:()，。！？；：（）#@＃＠*+＊＋]|$)/.test(rest) &&
      !/^(?:urgent|critical|high|medium|med|low)(?:\s|$)/i.test(rest) &&
      !/^(?:紧急|高|中|低)(?:[\s.,!?;:()，。！？；：（）#@＃＠*+＊＋]|$)/.test(rest)
    ) {
      return { title: rest.trim(), dueDate: today }
    }
  }

  return { title: input, dueDate: null }
}

function buildWorkingText(
  input: string,
  consumed: Array<{ start: number; end: number }>,
): string {
  const chars = input.split('')
  for (const c of consumed) {
    for (let i = c.start; i < c.end; i++) {
      if (i < chars.length) chars[i] = ' '
    }
  }
  return chars.join('')
}
