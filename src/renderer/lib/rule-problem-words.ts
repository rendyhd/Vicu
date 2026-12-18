import { t, type TranslationKey } from '../../shared/i18n'
import type { RuleProblem, RuleValueKind } from '../../shared/custom-list-rule'
import type { RuleNameProblem } from '../../shared/rule-editing'

// Why a custom list's rule does not read (contract 3.5), in the language shown (semantics 28). The
// rule gives the problem's parts; its own English stays what the vectors pin, and
// `rule-problem-words.test.ts` keeps the catalog's English equal to it.

type PlainProblem = Exclude<RuleProblem['id'], 'expectedOperator' | 'unsupportedField' | 'needsValue' | 'unknownField' | 'badValue'>

const PLAIN: Record<PlainProblem, TranslationKey> = {
  missingClose: 'customLists.rule.missingClose',
  endsAfterJoin: 'customLists.rule.endsAfterJoin',
  closeWithoutOpen: 'customLists.rule.closeWithoutOpen',
  emptyGroup: 'customLists.rule.emptyGroup',
  groupEndsAfterJoin: 'customLists.rule.groupEndsAfterJoin',
  expectedJoin: 'customLists.rule.expectedJoin',
  startsWithJoin: 'customLists.rule.startsWithJoin',
  twoJoins: 'customLists.rule.twoJoins',
  expectedField: 'customLists.rule.expectedField',
  missingQuote: 'customLists.rule.missingQuote',
  tooManyGroups: 'customLists.rule.tooManyGroups',
  tooLong: 'customLists.rule.tooLong',
  tooManyBusinessDays: 'customLists.rule.tooManyBusinessDays',
  likeFields: 'customLists.rule.likeFields',
  creatorOperators: 'customLists.rule.creatorOperators',
}

const BAD_VALUE: Record<RuleValueKind, TranslationKey> = {
  bool: 'customLists.rule.notBool',
  whole: 'customLists.rule.notWhole',
  number: 'customLists.rule.notNumber',
  date: 'customLists.rule.notDate',
  value: 'customLists.rule.notValue',
}

/** The problem of a rule, or of a name the editor's text uses, as a sentence. */
export function ruleProblemWords(problem: RuleProblem | RuleNameProblem): string {
  // What the person typed is shown as typed, so nothing in it is escaped or read as markup.
  const plain = { interpolation: { escapeValue: false } }
  switch (problem.id) {
    case 'noLabel': return t('customLists.rule.noLabel', { name: problem.name, ...plain })
    case 'noProject': return t('customLists.rule.noProject', { name: problem.name, ...plain })
    case 'expectedOperator': return t('customLists.rule.expectedOperator', { field: problem.field, ...plain })
    case 'unsupportedField': return t('customLists.rule.unsupportedField', { field: problem.field, ...plain })
    case 'needsValue': return t('customLists.rule.needsValue', { term: `${problem.field} ${problem.op}`, ...plain })
    case 'unknownField':
      return problem.near
        ? t('customLists.rule.unknownFieldNear', { field: problem.field, near: problem.near, ...plain })
        : t('customLists.rule.unknownField', { field: problem.field, ...plain })
    case 'badValue': return t(BAD_VALUE[problem.what], { value: problem.value, ...plain })
    default: return t(PLAIN[problem.id])
  }
}
