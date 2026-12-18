import { describe, expect, it } from 'vitest'
import fixture from '../../../../test-fixtures/cross-app-semantics-v1.json'
import { parseRule, ruleProblemText, validateRule, type RuleProblem } from '../../../shared/custom-list-rule'
import { ruleFromDisplay } from '../../../shared/rule-editing'
import { ruleProblemWords } from '../rule-problem-words'

// Contract section 28: the catalog's English for a rule's problem is the rule's own English.

const PROBLEMS: RuleProblem[] = [
  { id: 'missingClose' }, { id: 'endsAfterJoin' }, { id: 'closeWithoutOpen' }, { id: 'emptyGroup' }, { id: 'groupEndsAfterJoin' },
  { id: 'expectedJoin' }, { id: 'startsWithJoin' }, { id: 'twoJoins' }, { id: 'expectedField' }, { id: 'missingQuote' },
  { id: 'tooManyGroups' }, { id: 'tooLong' }, { id: 'tooManyBusinessDays' }, { id: 'likeFields' }, { id: 'creatorOperators' },
  { id: 'expectedOperator', field: 'done' }, { id: 'unsupportedField', field: 'bucket_id' }, { id: 'needsValue', field: 'priority', op: '>=' },
  { id: 'unknownField', field: 'prio', near: 'priority' }, { id: 'unknownField', field: 'zzz', near: null },
  { id: 'badValue', value: 'maybe', what: 'bool' }, { id: 'badValue', value: '1.5', what: 'whole' }, { id: 'badValue', value: 'x', what: 'number' },
  { id: 'badValue', value: 'soon', what: 'date' }, { id: 'badValue', value: '', what: 'value' },
]

const RULES = [
  '(done = false', 'done = false &&', 'done = false)', '()', '(done = false &&)', 'done = false priority = 3', '&& done = false',
  'done = false && && priority = 3', '= 3', 'done', 'priority >=', 'title = "abc', 'bucket_id = 3', 'prio = 3', 'zzz = 3',
  'priority like 3', 'created_by > 3', 'done = maybe', 'priority = 1.5', 'percent_done = x', 'due_date < soon', 'title = a<b & "c"',
]

describe("a rule's problem in English equals the rule's own text", () => {
  it('every problem', () => {
    for (const problem of PROBLEMS) expect(ruleProblemWords(problem)).toBe(ruleProblemText(problem))
  })

  it('what real rules report', () => {
    let seen = 0
    for (const rule of RULES) {
      const parsed = parseRule(rule)
      const error = parsed.ok ? validateRule(rule) : parsed.error
      if (!error) continue
      seen++
      expect(error.message).toBe(ruleProblemText(error.problem))
      expect(ruleProblemWords(error.problem), rule).toBe(error.message)
    }
    expect(seen).toBeGreaterThan(15)
  })

  it('the invalid rules of the vectors', () => {
    const texts: string[] = []
    const collect = (value: unknown): void => {
      if (Array.isArray(value)) value.forEach(collect)
      else if (value && typeof value === 'object') {
        const entry = value as Record<string, unknown>
        if (typeof entry.rule === 'string') texts.push(entry.rule)
        Object.values(entry).forEach(collect)
      }
    }
    collect((fixture as unknown as { customListRule: unknown }).customListRule)
    expect(texts.length).toBeGreaterThan(0)
    for (const rule of texts) {
      const error = validateRule(rule)
      if (error) expect(ruleProblemWords(error.problem), rule).toBe(error.message)
    }
  })

  it('a name nothing has, with what was typed shown as typed', () => {
    const labels = [{ id: 1, name: 'Home' }]
    for (const text of ['labels = "R&D <x>"', 'project = Nowhere']) {
      const saved = ruleFromDisplay(text, labels, [])
      expect('problem' in saved).toBe(true)
      if ('problem' in saved) expect(ruleProblemWords(saved.detail)).toBe(saved.problem)
    }
  })
})
