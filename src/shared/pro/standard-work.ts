/**
 * Leader Standard Work (Pro · Work mode): operational rhythms (daily workdays, weekly, monthly)
 * built around a living written method ("the best known way today"), Gemba deviations, and PDCA
 * improvements. Counts and stability only — never gamified streaks.
 *
 * Only imports its siblings so every tsconfig can include it.
 */
import { addLocalDays, isoWeekday, type LocalDate } from '../due-dates'
import {
  recordValue,
  type ProLedger,
  type StandardWorkCadence,
  type StandardWorkDeviation,
  type StandardWorkMonthRule,
  type StandardWorkPdca,
  type StandardWorkRun,
  type StandardWorkValue,
} from './ledger'
import { DEFAULT_WORKDAYS, isWorkingDay } from './working-days'

export const STANDARD_CADENCES: readonly StandardWorkCadence[] = ['daily', 'weekly', 'monthly']

export interface StandardWorkItem {
  id: string
  value: StandardWorkValue
}

export type HistoryCell = 'done' | 'deviation' | 'ooo' | 'miss' | 'open'

export interface MonthlyStability {
  /** Workdays in the current month up to today where all daily standards were done (or deviation). */
  doneWorkdays: number
  /** Non-OOO workdays in the current month up to today. */
  totalWorkdays: number
  /** Deviations logged in the current month across all standards. */
  deviations: number
  /** Open (unresolved) PDCA ideas across all standards. */
  openPdca: number
}

export function cadenceOf(value: string | undefined): StandardWorkCadence {
  return value === 'weekly' || value === 'monthly' ? value : 'daily'
}

export function monthRuleOf(value: string | null | undefined): StandardWorkMonthRule {
  return value === 'last_workday' || value === 'day' ? value : 'first_workday'
}

/** ISO Monday starting the week that contains `day`. */
export function weekStartMonday(day: LocalDate): LocalDate {
  const wd = isoWeekday(day) // 1..7 (Mon..Sun)
  return addLocalDays(day, -(wd - 1))
}

/** Period key for a run: YYYY-MM-DD (daily), Monday YYYY-MM-DD (weekly), YYYY-MM (monthly). */
export function periodKeyOf(cadence: StandardWorkCadence, day: LocalDate): string {
  if (cadence === 'daily') return day
  if (cadence === 'weekly') return weekStartMonday(day)
  return day.slice(0, 7)
}

function pad2(n: number): string {
  return String(n).padStart(2, '0')
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate()
}

function monthDate(year: number, month: number, day: number): LocalDate {
  return `${year}-${pad2(month)}-${pad2(day)}`
}

export function firstWorkdayOfMonth(year: number, month: number, workdays: readonly number[] = DEFAULT_WORKDAYS): LocalDate {
  const total = daysInMonth(year, month)
  for (let d = 1; d <= total; d++) {
    const candidate = monthDate(year, month, d)
    if (isWorkingDay(candidate, workdays)) return candidate
  }
  return monthDate(year, month, 1)
}

export function lastWorkdayOfMonth(year: number, month: number, workdays: readonly number[] = DEFAULT_WORKDAYS): LocalDate {
  const total = daysInMonth(year, month)
  for (let d = total; d >= 1; d--) {
    const candidate = monthDate(year, month, d)
    if (isWorkingDay(candidate, workdays)) return candidate
  }
  return monthDate(year, month, total)
}

/** The target local date for a monthly standard inside `year`/`month`. */
export function monthlyTargetDay(
  standard: Pick<StandardWorkValue, 'month_rule' | 'month_day'>,
  year: number,
  month: number,
  workdays: readonly number[] = DEFAULT_WORKDAYS,
): LocalDate {
  const rule = monthRuleOf(standard.month_rule)
  if (rule === 'first_workday') return firstWorkdayOfMonth(year, month, workdays)
  if (rule === 'last_workday') return lastWorkdayOfMonth(year, month, workdays)
  const clamped = Math.max(1, Math.min(daysInMonth(year, month), Math.floor(standard.month_day ?? 1)))
  return monthDate(year, month, clamped)
}

/** All active standards in the ledger, ordered by explicit order, then title, then id. */
export function standardsOf(ledger: ProLedger | null | undefined): StandardWorkItem[] {
  const items: StandardWorkItem[] = []
  for (const id of Object.keys(ledger?.standards ?? {})) {
    const value = recordValue(ledger?.standards, id)
    if (!value || typeof value.title !== 'string') continue
    items.push({ id, value })
  }
  return items.sort((a, b) => {
    const oa = a.value.order ?? Number.MAX_SAFE_INTEGER
    const ob = b.value.order ?? Number.MAX_SAFE_INTEGER
    if (oa !== ob) return oa - ob
    const ta = a.value.title.toLowerCase()
    const tb = b.value.title.toLowerCase()
    return ta < tb ? -1 : ta > tb ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0
  })
}

export function runOf(standard: StandardWorkValue, day: LocalDate): StandardWorkRun | null {
  const key = periodKeyOf(cadenceOf(standard.cadence), day)
  return standard.runs?.[key] ?? null
}

export function isRunCompleted(run: StandardWorkRun | null | undefined): boolean {
  return run?.status === 'done' || run?.status === 'deviation'
}

/**
 * Whether a standard should appear in Today's Standard Work strip on `today`.
 * - Daily: every working day (unless marked OOO).
 * - Weekly: on its target weekday, or still open after its target weekday in the same week;
 *   if no target weekday is set, on working days until completed that week.
 * - Monthly: on its target date, or still open after its target date in the same month.
 */
export function isStandardDueToday(
  standard: StandardWorkValue,
  today: LocalDate,
  workdays: readonly number[] = DEFAULT_WORKDAYS,
): boolean {
  const cadence = cadenceOf(standard.cadence)
  const run = runOf(standard, today)
  if (run?.status === 'ooo') return false
  if (cadence === 'daily') return isWorkingDay(today, workdays)
  if (cadence === 'weekly') {
    if (!isWorkingDay(today, workdays)) return false
    const wd = standard.weekday
    if (typeof wd === 'number' && wd >= 1 && wd <= 7) {
      const todayWd = isoWeekday(today)
      if (todayWd === wd) return true
      return todayWd > wd && !isRunCompleted(run)
    }
    return !isRunCompleted(run)
  }
  const [year, month] = today.split('-').map(Number)
  const target = monthlyTargetDay(standard, year, month, workdays)
  if (today === target) return true
  return today > target && isWorkingDay(today, workdays) && !isRunCompleted(run)
}

/** Recent period history cells (oldest -> newest) for the quiet stability dots. */
export function recentHistory(
  standard: StandardWorkValue,
  today: LocalDate,
  workdays: readonly number[] = DEFAULT_WORKDAYS,
  count?: number,
): HistoryCell[] {
  const cadence = cadenceOf(standard.cadence)
  const keys: string[] = []
  if (cadence === 'daily') {
    const limit = count ?? 10
    let cursor = today
    let guard = 0
    while (keys.length < limit && guard < 120) {
      guard++
      if (isWorkingDay(cursor, workdays)) keys.push(cursor)
      cursor = addLocalDays(cursor, -1)
    }
    keys.reverse()
  } else if (cadence === 'weekly') {
    const limit = count ?? 6
    const thisWeek = weekStartMonday(today)
    for (let i = limit - 1; i >= 0; i--) keys.push(addLocalDays(thisWeek, -7 * i))
  } else {
    const limit = count ?? 6
    const [y0, m0] = today.split('-').map(Number)
    for (let i = limit - 1; i >= 0; i--) {
      const totalMonths = y0 * 12 + (m0 - 1) - i
      const y = Math.floor(totalMonths / 12)
      const m = (totalMonths % 12) + 1
      keys.push(`${y}-${pad2(m)}`)
    }
  }
  const currentKey = periodKeyOf(cadence, today)
  return keys.map((key) => {
    const run = standard.runs?.[key]
    if (run?.status === 'done') return 'done'
    if (run?.status === 'deviation') return 'deviation'
    if (run?.status === 'ooo') return 'ooo'
    return key === currentKey ? 'open' : 'miss'
  })
}

/** Calm monthly stability counts (never a score or gamified streak). */
export function monthlyStability(
  standards: readonly StandardWorkItem[],
  today: LocalDate,
  workdays: readonly number[] = DEFAULT_WORKDAYS,
): MonthlyStability {
  const [year, month, todayDay] = today.split('-').map(Number)
  const monthPrefix = `${year}-${pad2(month)}`
  const daily = standards.filter((item) => cadenceOf(item.value.cadence) === 'daily')

  let totalWorkdays = 0
  let doneWorkdays = 0
  if (daily.length > 0) {
    for (let d = 1; d <= todayDay; d++) {
      const day = monthDate(year, month, d)
      if (!isWorkingDay(day, workdays)) continue
      const allOoo = daily.every((item) => item.value.runs?.[day]?.status === 'ooo')
      if (allOoo) continue
      totalWorkdays++
      const allHandled = daily.every((item) => {
        const status = item.value.runs?.[day]?.status
        return status === 'done' || status === 'deviation' || status === 'ooo'
      })
      if (allHandled) doneWorkdays++
    }
  }

  let deviations = 0
  let openPdca = 0
  for (const item of standards) {
    for (const dev of item.value.deviations ?? []) {
      if (dev.at.startsWith(monthPrefix)) deviations++
    }
    for (const idea of item.value.pdca ?? []) {
      if (!idea.resolved) openPdca++
    }
  }
  return { doneWorkdays, totalWorkdays, deviations, openPdca }
}

/** Recent deviations across all standards within the last `days` days (for Live Pro blocks in meetings). */
export function recentStandardDeviations(
  standards: readonly StandardWorkItem[],
  today: LocalDate,
  days = 7,
): Array<{ standardId: string; standardTitle: string; version: number; deviation: StandardWorkDeviation }> {
  const cutoff = addLocalDays(today, -days)
  const out: Array<{ standardId: string; standardTitle: string; version: number; deviation: StandardWorkDeviation }> = []
  for (const item of standards) {
    for (const dev of item.value.deviations ?? []) {
      if (dev.at >= cutoff && dev.at <= today) {
        out.push({ standardId: item.id, standardTitle: item.value.title, version: item.value.version, deviation: dev })
      }
    }
  }
  return out.sort((a, b) => (a.deviation.at > b.deviation.at ? -1 : a.deviation.at < b.deviation.at ? 1 : 0))
}

// --- Pure Updaters -----------------------------------------------------------------------------

export function withRunToggled(standard: StandardWorkValue, day: LocalDate, nowIso: string): StandardWorkValue {
  const key = periodKeyOf(cadenceOf(standard.cadence), day)
  const runs = { ...(standard.runs ?? {}) }
  const current = runs[key]
  if (isRunCompleted(current)) {
    if (current?.checked_steps?.length) {
      runs[key] = { ...current, status: 'open' }
      delete runs[key]
    } else {
      delete runs[key]
    }
  } else {
    runs[key] = { ...(current ?? {}), status: 'done', at: nowIso }
  }
  return { ...standard, runs }
}

export function withStepToggled(standard: StandardWorkValue, day: LocalDate, stepId: string): StandardWorkValue {
  const key = periodKeyOf(cadenceOf(standard.cadence), day)
  const runs = { ...(standard.runs ?? {}) }
  const current = runs[key] ?? { status: 'open' as unknown as StandardWorkRun['status'], checked_steps: [] }
  const existing = new Set(current.checked_steps ?? [])
  if (existing.has(stepId)) existing.delete(stepId)
  else existing.add(stepId)
  runs[key] = { ...current, checked_steps: [...existing] }
  return { ...standard, runs }
}

export function withOutOfOffice(standard: StandardWorkValue, day: LocalDate, nowIso: string): StandardWorkValue {
  const key = periodKeyOf(cadenceOf(standard.cadence), day)
  const runs = { ...(standard.runs ?? {}) }
  runs[key] = { status: 'ooo', at: nowIso }
  return { ...standard, runs }
}

export function withDeviationAdded(
  standard: StandardWorkValue,
  day: LocalDate,
  deviation: StandardWorkDeviation,
  nowIso: string,
): StandardWorkValue {
  const key = periodKeyOf(cadenceOf(standard.cadence), day)
  const runs = { ...(standard.runs ?? {}) }
  runs[key] = { ...(runs[key] ?? {}), status: 'deviation', at: nowIso }
  const deviations = [deviation, ...(standard.deviations ?? [])]
  return { ...standard, runs, deviations }
}

export function withPdcaAdded(standard: StandardWorkValue, idea: StandardWorkPdca): StandardWorkValue {
  return { ...standard, pdca: [idea, ...(standard.pdca ?? [])] }
}

export function withPdcaResolved(standard: StandardWorkValue, ideaId: string, day: LocalDate | null): StandardWorkValue {
  const pdca = (standard.pdca ?? []).map((idea) => (idea.id === ideaId ? { ...idea, resolved: day } : idea))
  return { ...standard, pdca }
}

export function withStandardVersionBumped(
  standard: StandardWorkValue,
  update: { steps?: StandardWorkValue['steps']; changeNote: string; today: LocalDate },
): StandardWorkValue {
  return {
    ...standard,
    version: Math.max(1, standard.version) + 1,
    updated_on: update.today,
    change_note: update.changeNote.trim() || null,
    steps: update.steps ?? standard.steps,
  }
}
