import { inNextWeek, nextWeekDay, toLocalDate } from '../due-dates'
import type { WeekStart } from '../../../shared/week-start'
import { eveningTime, type TimeOfDay } from '../../../shared/when-choices'

/**
 * Conservative Chinese (Simplified) date and time extraction for the quick-add parser.
 * Shared semantics with Vicu-Mobile (`ZhDates.kt`); pinned by `test-fixtures/nlp-corpus-v1.json`.
 */

export interface ZhDatePhrase {
  start: number
  end: number
  dueDate: Date
  hasTime: boolean
  namesDate: boolean
}

export interface ZhDateOptions {
  reference: Date
  weekStart: WeekStart
  timesOfDay: readonly TimeOfDay[]
  prefer?: { start: number; end: number }
}

type AtomKind = 'date' | 'time' | 'relative'

interface ZhAtom {
  kind: AtomKind
  start: number
  end: number
  date?: Date
  hour?: number
  minute?: number
  moment?: Date
  movesWhenTimePassed?: boolean
  weekday?: boolean
  fixedTime?: { hour: number; minute: number }
  needsDate?: boolean
}

const ZH_DIGIT_MAP: Record<string, number> = {
  零: 0,
  〇: 0,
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
  十一: 11,
  十二: 12,
}

export const ZH_WEEKDAY_MAP: Record<string, number> = {
  一: 1,
  二: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  日: 7,
  天: 7,
}

const ZH_PERIOD_PREFIX = '(凌晨|早上|早晨|上午|中午|下午|傍晚|晚上)'
const ZH_HOUR_NUM = '(?:\\d{1,2}|十二|十一|十|[一二两三四五六七八九])'
const ZH_CLOCK_BODY = `(${ZH_HOUR_NUM})点(?:(半)|(\\d{1,2})分?|(一刻)|(三刻))?`
const ZH_OPT_FOLLOWING_TIME = `(?:\\s*(?:(?:${ZH_PERIOD_PREFIX}\\s*)?(?:${ZH_HOUR_NUM}点(?:半|\\d{1,2}分?|一刻|三刻)?|\\d{1,2}:\\d{2})|${ZH_PERIOD_PREFIX}))?`

// Past phrases, including any time/period directly attached to them (e.g. "昨天下午3点", "上周五早上9点").
const ZH_PAST_RE = new RegExp(
  `(?:(?:昨天晚上|昨晚|昨天|前天|去年|上个?月|上(?:周|个?星期|个?礼拜)[一二三四五六日天末]?)${ZH_OPT_FOLLOWING_TIME}|\\d+个?(?:分钟|小时|天|周|星期|个月|月|年)[之以]?前)`,
  'g',
)

// Enclosed spans whose inner dates/times must stay in the title (e.g. "找小王（明天下午3点）").
const ENCLOSED_SPAN_RE = /\([^()]*\)|（[^（）]*）|“[^“”]*”|"[^"]*"/g

const ZH_REL_TIME_RE = /(\d+|半|一|二|两|三|四|五|六|七|八|九|十)个?(分钟|小时)[之以]?后/g
const ZH_REL_DATE_RE = /(\d+|一|二|两|三|四|五|六|七|八|九|十)个?(天|周|星期|个月|年)[之以]?后/g
const ZH_DAY_RE = /(大后天|后天|明天|今天)(?:晚上)?/g
const ZH_TONIGHT_RE = /今晚/g
const ZH_NEXT_PERIOD_RE = /下(?:个?月|月|(?:周|个?星期|个?礼拜)(?![一二三四五六日天末]))/g
const ZH_YMD_RE = /(?:(\d{4})年)?(\d{1,2})月(\d{1,2})[日号]/g
const ZH_WEEKDAY_RE = /(本|这|这个|下|下个)?(?:周|星期|礼拜)([一二三四五六日天])/g

const ZH_CLOCK_POINT_RE = new RegExp(`(?:${ZH_PERIOD_PREFIX}\\s*)?${ZH_CLOCK_BODY}`, 'g')
const ZH_CLOCK_AFTER_PREFIX_RE = new RegExp(`^\\s*${ZH_CLOCK_BODY}`)
const ZH_EVENING_CLOCK_LOOKAHEAD_RE = /^\s*(?:\d{1,2}|十二|十一|十|[一二两三四五六七八九])(?:点|:\d{2})/
const ZH_PERIOD_COLON_RE = new RegExp(`${ZH_PERIOD_PREFIX}\\s*(\\d{1,2}):(\\d{2})`, 'g')
const ZH_COLON_AFTER_DATE_RE = /(?<!\d)(\d{1,2}):(\d{2})(?!\d)/g
const ZH_BARE_PERIOD_RE = /(早上|早晨|上午|中午|下午|傍晚|晚上)/g

const ZH_TIME_AFTER_RE = new RegExp(`^[\\s,]*(?:${ZH_PERIOD_PREFIX}|${ZH_HOUR_NUM}点|\\d{1,2}:\\d{2})`)
const ZH_EDGE_GAP_RE = /^[\s.,!?;:()，。！？；：（）]*$/
const ZH_MERGE_GAP_RE = /^[\s,，]*$/

export function parseZhNumber(raw: string): number | null {
  if (/^\d+$/.test(raw)) return Number(raw)
  return ZH_DIGIT_MAP[raw] ?? null
}

function overlapsConsumed(start: number, end: number, consumed: ReadonlyArray<{ start: number; end: number }>): boolean {
  return consumed.some((c) => start < c.end && end > c.start)
}

function maskIgnoredSpans(text: string): string {
  const withoutPast = text.replace(ZH_PAST_RE, (m) => ' '.repeat(m.length))
  return withoutPast.replace(ENCLOSED_SPAN_RE, (m) => ' '.repeat(m.length))
}

function parseMinutePart(half: string | undefined, mins: string | undefined, q1: string | undefined, q3: string | undefined): number {
  if (half) return 30
  if (mins) return Number(mins)
  if (q1) return 15
  if (q3) return 45
  return 0
}

function parseClockTime(period: string | undefined, hourRaw: string, minute: number): { hour: number; minute: number } | null {
  const h = parseZhNumber(hourRaw)
  if (h === null || minute < 0 || minute > 59) return null
  let hour = h
  if (period) {
    if (period === '下午' || period === '傍晚' || period === '晚上') {
      if (hour >= 1 && hour <= 11) hour += 12
      else if (hour < 0 || hour > 23) return null
    } else if (period === '中午') {
      if (hour >= 1 && hour <= 5) hour += 12
      else if (hour < 11 || hour > 13) return null
    } else if (period === '凌晨') {
      if (hour === 12) hour = 0
      else if (hour < 0 || hour > 11) return null
    } else {
      // 早上 / 早晨 / 上午
      if (hour < 0 || hour > 12) return null
    }
  } else if (hour < 0 || hour > 23) {
    return null
  }
  return { hour, minute }
}

function periodDefaultTime(period: string, timesOfDay: readonly TimeOfDay[]): { hour: number; minute: number } | null {
  const findByName = (target: string): string | null =>
    timesOfDay.find((t) => t.name.toLowerCase() === target)?.time ?? null

  let hhmm: string | null = null
  if (period === '早上' || period === '早晨' || period === '上午') hhmm = findByName('morning') ?? '09:00'
  else if (period === '中午') hhmm = findByName('noon') ?? '12:00'
  else if (period === '下午') hhmm = findByName('afternoon') ?? '15:00'
  else if (period === '晚上' || period === '傍晚') hhmm = eveningTime(timesOfDay) ?? '18:00'
  if (!hhmm) return null
  return { hour: Number(hhmm.slice(0, 2)), minute: Number(hhmm.slice(3, 5)) }
}

function localDate(year: number, month: number, day: number): Date | null {
  if (month < 1 || month > 12 || day < 1 || day > 31) return null
  const d = new Date(year, month - 1, day, 0, 0, 0, 0)
  if (d.getFullYear() !== year || d.getMonth() !== month - 1 || d.getDate() !== day) return null
  return d
}

function addDays(base: Date, days: number): Date {
  return new Date(base.getFullYear(), base.getMonth(), base.getDate() + days, 0, 0, 0, 0)
}

function addMonths(base: Date, months: number): Date {
  const targetMonth = base.getMonth() + months
  const year = base.getFullYear() + Math.floor(targetMonth / 12)
  const month = ((targetMonth % 12) + 12) % 12
  const maxDay = new Date(year, month + 1, 0).getDate()
  return new Date(year, month, Math.min(base.getDate(), maxDay), 0, 0, 0, 0)
}

function isoWeekday(d: Date): number {
  const day = d.getDay()
  return day === 0 ? 7 : day
}

function sameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()
}

function collectRelativeAtoms(masked: string, reference: Date, today: Date, atoms: ZhAtom[]): void {
  for (const m of masked.matchAll(ZH_REL_TIME_RE)) {
    const start = m.index!
    const end = start + m[0].length
    const unit = m[2]
    let minutes: number
    if (m[1] === '半') {
      if (unit !== '小时') continue
      minutes = 30
    } else {
      const n = parseZhNumber(m[1])
      if (!n || n <= 0 || n > 100_000) continue
      minutes = unit === '小时' ? n * 60 : n
    }
    atoms.push({ kind: 'relative', start, end, moment: new Date(reference.getTime() + minutes * 60_000) })
  }

  for (const m of masked.matchAll(ZH_REL_DATE_RE)) {
    const start = m.index!
    const end = start + m[0].length
    const n = parseZhNumber(m[1])
    if (!n || n <= 0 || n > 100_000) continue
    const unit = m[2]
    const date =
      unit === '天'
        ? addDays(today, n)
        : unit === '周' || unit === '星期'
          ? addDays(today, n * 7)
          : unit === '个月'
            ? addMonths(today, n)
            : addMonths(today, n * 12)
    atoms.push({ kind: 'date', start, end, date })
  }
}

function collectCalendarAndDayAtoms(masked: string, today: Date, options: ZhDateOptions, atoms: ZhAtom[]): void {
  const { reference, weekStart, timesOfDay } = options

  for (const m of masked.matchAll(ZH_YMD_RE)) {
    const start = m.index!
    const end = start + m[0].length
    const year = m[1] ? Number(m[1]) : null
    const month = Number(m[2])
    const day = Number(m[3])
    let date: Date | null
    if (year !== null) {
      date = localDate(year, month, day)
    } else {
      date = localDate(today.getFullYear(), month, day)
      if (date && date < today) date = localDate(today.getFullYear() + 1, month, day)
    }
    if (date) atoms.push({ kind: 'date', start, end, date })
  }

  for (const m of masked.matchAll(ZH_DAY_RE)) {
    const start = m.index!
    const end = start + m[0].length
    const word = m[1]
    const offset = word === '今天' ? 0 : word === '明天' ? 1 : word === '后天' ? 2 : 3
    const hasEvening = m[0].endsWith('晚上')
    if (hasEvening && ZH_EVENING_CLOCK_LOOKAHEAD_RE.test(masked.slice(end))) {
      atoms.push({ kind: 'date', start, end: start + word.length, date: addDays(today, offset) })
      continue
    }
    const fixedTime = hasEvening ? (periodDefaultTime('晚上', timesOfDay) ?? undefined) : undefined
    atoms.push({ kind: 'date', start, end, date: addDays(today, offset), fixedTime })
  }

  for (const m of masked.matchAll(ZH_TONIGHT_RE)) {
    const start = m.index!
    const end = start + m[0].length
    const clockAfter = ZH_CLOCK_AFTER_PREFIX_RE.exec(masked.slice(end))
    if (clockAfter) {
      const minute = parseMinutePart(clockAfter[2], clockAfter[3], clockAfter[4], clockAfter[5])
      const parsed = parseClockTime('晚上', clockAfter[1], minute)
      if (parsed) {
        atoms.push({ kind: 'date', start, end: end + clockAfter[0].length, date: today, fixedTime: parsed })
        continue
      }
    }
    const fixedTime = periodDefaultTime('晚上', timesOfDay)
    if (fixedTime) atoms.push({ kind: 'date', start, end, date: today, fixedTime })
  }

  for (const m of masked.matchAll(ZH_NEXT_PERIOD_RE)) {
    const start = m.index!
    const end = start + m[0].length
    const date = m[0].includes('月')
      ? addMonths(today, 1)
      : (() => {
          const [y, mo, d] = nextWeekDay(toLocalDate(reference), weekStart).split('-').map(Number)
          return new Date(y, mo - 1, d, 0, 0, 0, 0)
        })()
    atoms.push({ kind: 'date', start, end, date })
  }
}

function collectWeekdayAtoms(masked: string, remaining: string, today: Date, options: ZhDateOptions, atoms: ZhAtom[]): void {
  const { reference, weekStart, prefer } = options

  for (const m of masked.matchAll(ZH_WEEKDAY_RE)) {
    const start = m.index!
    const end = start + m[0].length
    const prefix = m[1] ?? ''
    const targetIso = ZH_WEEKDAY_MAP[m[2]]
    if (!targetIso) continue

    if (prefix === '') {
      if (masked[end] === '的') continue
      const ofEvery = prefer !== undefined && start < prefer.end && end > prefer.start
      const hasTimeAfter = ZH_TIME_AFTER_RE.test(masked.slice(end))
      const atStart = ZH_EDGE_GAP_RE.test(remaining.slice(0, start))
      const atEnd = ZH_EDGE_GAP_RE.test(remaining.slice(end))
      if (!ofEvery && !hasTimeAfter && !atStart && !atEnd) continue
    }

    const isNext = prefix === '下' || prefix === '下个'
    const date = isNext
      ? (() => {
          const [y, mo, d] = inNextWeek(toLocalDate(reference), targetIso, weekStart).split('-').map(Number)
          return new Date(y, mo - 1, d, 0, 0, 0, 0)
        })()
      : addDays(today, (targetIso - isoWeekday(today) + 7) % 7)

    atoms.push({ kind: 'date', start, end, date, movesWhenTimePassed: !isNext, weekday: true })
  }
}

function collectTimeAtoms(masked: string, timesOfDay: readonly TimeOfDay[], atoms: ZhAtom[]): void {
  for (const m of masked.matchAll(ZH_CLOCK_POINT_RE)) {
    const start = m.index!
    const end = start + m[0].length
    const period = m[1]
    const hourRaw = m[2]
    const minute = parseMinutePart(m[3], m[4], m[5], m[6])
    const isArabic = /^\d+$/.test(hourRaw)
    const hasMinutePart = Boolean(m[3] || m[4] || m[5] || m[6])
    if (!period && !isArabic && !hasMinutePart) continue
    const parsed = parseClockTime(period, hourRaw, minute)
    if (parsed) atoms.push({ kind: 'time', start, end, hour: parsed.hour, minute: parsed.minute })
  }

  for (const m of masked.matchAll(ZH_PERIOD_COLON_RE)) {
    const start = m.index!
    const end = start + m[0].length
    const parsed = parseClockTime(m[1], m[2], Number(m[3]))
    if (parsed) atoms.push({ kind: 'time', start, end, hour: parsed.hour, minute: parsed.minute })
  }

  for (const m of masked.matchAll(ZH_COLON_AFTER_DATE_RE)) {
    const hour = Number(m[1])
    const minute = Number(m[2])
    if (hour <= 23 && minute <= 59) {
      atoms.push({ kind: 'time', start: m.index!, end: m.index! + m[0].length, hour, minute, needsDate: true })
    }
  }

  for (const m of masked.matchAll(ZH_BARE_PERIOD_RE)) {
    const parsed = periodDefaultTime(m[1], timesOfDay)
    if (parsed) {
      atoms.push({ kind: 'time', start: m.index!, end: m.index! + m[0].length, hour: parsed.hour, minute: parsed.minute, needsDate: true })
    }
  }
}

function selectNonOverlapping(atoms: ZhAtom[], consumed: ReadonlyArray<{ start: number; end: number }>): ZhAtom[] {
  const sorted = atoms
    .filter((a) => !overlapsConsumed(a.start, a.end, consumed))
    .sort((a, b) => a.start - b.start || b.end - a.end)
  const selected: ZhAtom[] = []
  let lastEnd = 0
  for (const atom of sorted) {
    if (atom.start >= lastEnd) {
      selected.push(atom)
      lastEnd = atom.end
    }
  }
  return selected
}

function mergeZhAtoms(
  selected: ZhAtom[],
  working: string,
  consumed: ReadonlyArray<{ start: number; end: number }>,
  reference: Date,
  today: Date,
): ZhDatePhrase[] {
  const phrases: ZhDatePhrase[] = []
  for (let i = 0; i < selected.length; i++) {
    const first = selected[i]
    const second = selected[i + 1]
    if (
      second &&
      first.kind === 'date' &&
      !first.fixedTime &&
      second.kind === 'time' &&
      !overlapsConsumed(first.end, second.start, consumed) &&
      ZH_MERGE_GAP_RE.test(working.slice(first.end, second.start))
    ) {
      let d = new Date(first.date!.getFullYear(), first.date!.getMonth(), first.date!.getDate(), second.hour!, second.minute!, 0, 0)
      if (first.movesWhenTimePassed && sameDay(d, reference) && d < reference) {
        d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 7, d.getHours(), d.getMinutes(), 0, 0)
      }
      phrases.push({ start: first.start, end: second.end, dueDate: d, hasTime: true, namesDate: true })
      i++
      continue
    }

    if (first.kind === 'relative') {
      phrases.push({ start: first.start, end: first.end, dueDate: first.moment!, hasTime: true, namesDate: false })
    } else if (first.kind === 'date') {
      if (first.fixedTime) {
        const d = new Date(
          first.date!.getFullYear(),
          first.date!.getMonth(),
          first.date!.getDate(),
          first.fixedTime.hour,
          first.fixedTime.minute,
          0,
          0,
        )
        phrases.push({ start: first.start, end: first.end, dueDate: d, hasTime: true, namesDate: true })
      } else {
        phrases.push({ start: first.start, end: first.end, dueDate: first.date!, hasTime: false, namesDate: true })
      }
    } else if (first.kind === 'time' && !first.needsDate) {
      let d = new Date(today.getFullYear(), today.getMonth(), today.getDate(), first.hour!, first.minute!, 0, 0)
      if (d < reference) d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, d.getHours(), d.getMinutes(), 0, 0)
      phrases.push({ start: first.start, end: first.end, dueDate: d, hasTime: true, namesDate: false })
    }
  }
  return phrases
}

export function extractZhDatePhrases(
  working: string,
  remaining: string,
  consumed: ReadonlyArray<{ start: number; end: number }>,
  options: ZhDateOptions,
): ZhDatePhrase[] {
  if (!/[\u4E00-\u9FFF]/.test(working)) return []

  const { reference, timesOfDay } = options
  const today = new Date(reference.getFullYear(), reference.getMonth(), reference.getDate(), 0, 0, 0, 0)
  const masked = maskIgnoredSpans(working)
  const atoms: ZhAtom[] = []

  collectRelativeAtoms(masked, reference, today, atoms)
  collectCalendarAndDayAtoms(masked, today, options, atoms)
  collectWeekdayAtoms(masked, remaining, today, options, atoms)
  collectTimeAtoms(masked, timesOfDay, atoms)

  return mergeZhAtoms(selectNonOverlapping(atoms, consumed), working, consumed, reference, today)
}
