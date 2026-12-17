import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  firstPatternDay,
  nextPatternDay,
  patternApplies,
  patternCompletion,
  patternRepeat,
  patternText,
  readRepeatPattern,
  storedPattern,
  type RepeatPattern,
} from '../repeat-pattern'
import { catchUpPatch, completionPlan } from '../pro/repeat-rule'
import type { RepeatRule } from '../pro/prefs'

/**
 * The `repeatPatterns` vectors of test-fixtures/cross-app-semantics-v1.json (contract section 27).
 * Times are local wall-clock times, converted in the process time zone; the zone wrappers
 * (repeat-pattern*.test.ts) set `process.env.TZ` first. Vicu mobile runs the same block
 * (`RepeatPatternsFixtureTest`). Nothing here may build a Date at module scope.
 */

interface Reminder {
  reminder?: string
  relative_period?: number
  relative_to?: string
}
interface LocalTask {
  due?: string | null
  start?: string
  end?: string
  repeat_after?: number
  repeat_mode?: number
  reminders?: Reminder[]
}
interface Vectors {
  read: Array<{ value: unknown; expect: RepeatPattern | null }>
  repeat: Array<{ pattern: RepeatPattern; repeat_after: number; repeat_mode: number; plain: boolean }>
  applies: Array<{ pattern: RepeatPattern; repeat_after: number; repeat_mode: number; expect: boolean }>
  first: Array<{ pattern: RepeatPattern; from: string; expect: string }>
  next: Array<{ pattern: RepeatPattern; after: string; expect: string }>
  complete: Array<{ name: string; pattern: RepeatPattern; now: string; task: LocalTask; expect: LocalTask | null }>
  rule: Array<{ name: string; pattern: RepeatPattern; now: string; task: LocalTask; rule: RepeatRule; patches: unknown[]; ruleAfter: RepeatRule | null | 'unchanged'; catchUp: boolean }>
  catchUp: Array<{ name: string; pattern: RepeatPattern; today: string; task: LocalTask; until?: string; expect: LocalTask | null }>
  text: Array<{ pattern: RepeatPattern; expect: string }>
}

const vectors = (JSON.parse(readFileSync(join(process.cwd(), 'test-fixtures', 'cross-app-semantics-v1.json'), 'utf8')) as { repeatPatterns: Vectors }).repeatPatterns

const iso = (local: string) => new Date(local).toISOString()

/** A task, or the patch it gets, with instants for the local times. */
function instants(task: LocalTask): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  if (task.due !== undefined) out.due_date = task.due === null ? null : iso(task.due)
  if (task.start) out.start_date = iso(task.start)
  if (task.end) out.end_date = iso(task.end)
  if (task.repeat_after !== undefined) out.repeat_after = task.repeat_after
  if (task.repeat_mode !== undefined) out.repeat_mode = task.repeat_mode
  if (task.reminders) out.reminders = task.reminders.map((r) => (r.reminder ? { ...r, reminder: iso(r.reminder) } : r))
  return out
}

export function runRepeatPatternSuite({ zone, expectedOffsetMinutesInOctober }: { zone: string; expectedOffsetMinutesInOctober?: number }): void {
  describe(`repeatPatterns vectors (${zone})`, () => {
    if (expectedOffsetMinutesInOctober !== undefined) {
      it('runs in its zone', () => expect(new Date(2026, 9, 6).getTimezoneOffset()).toBe(expectedOffsetMinutesInOctober))
    }
    for (const v of vectors.read) it(`reads ${JSON.stringify(v.value)}`, () => expect(readRepeatPattern(v.value)).toEqual(v.expect))
    for (const { pattern, ...expected } of vectors.repeat) {
      it(`repeat of ${JSON.stringify(pattern)}`, () => {
        expect(patternRepeat(pattern)).toEqual(expected)
        expect(storedPattern(pattern)).toEqual(expected.plain ? null : pattern)
      })
    }
    for (const { pattern, expect: expected, ...task } of vectors.applies) {
      it(`applies ${JSON.stringify(pattern)} to ${JSON.stringify(task)}`, () => expect(patternApplies(pattern, task)).toBe(expected))
    }
    for (const v of vectors.first) it(`first of ${JSON.stringify(v.pattern)} from ${v.from}`, () => expect(firstPatternDay(v.pattern, v.from)).toBe(v.expect))
    for (const v of vectors.next) it(`next of ${JSON.stringify(v.pattern)} after ${v.after}`, () => expect(nextPatternDay(v.pattern, v.after)).toBe(v.expect))
    for (const v of vectors.complete) {
      it(`complete: ${v.name}`, () => {
        expect(patternCompletion(instants(v.task), v.pattern, new Date(v.now))).toEqual(v.expect && instants(v.expect))
      })
    }
    for (const v of vectors.rule) {
      it(`rule: ${v.name}`, () => {
        const plan = completionPlan({ id: 1, ...instants(v.task) }, v.rule, new Date(v.now), v.pattern)
        expect(plan).toEqual({ patches: v.patches, rule: v.ruleAfter === 'unchanged' ? undefined : v.ruleAfter, catchUp: v.catchUp })
      })
    }
    for (const v of vectors.catchUp) {
      it(`catch up: ${v.name}`, () => {
        expect(catchUpPatch({ id: 1, ...instants(v.task) }, v.today, v.until, v.pattern)).toEqual(v.expect && instants(v.expect))
      })
    }
    for (const v of vectors.text) it(v.expect, () => expect(patternText(v.pattern)).toBe(v.expect))
  })
}
