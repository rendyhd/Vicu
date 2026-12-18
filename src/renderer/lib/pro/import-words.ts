import { t } from '../../../shared/i18n'
import type { ImportProblem } from '../../../shared/pro/import'

// What an import did not read (contract 21.10), in the language shown (semantics 28). The reader
// gives the problem's parts and keeps its English; `import-words.test.ts` keeps the catalog equal.

/** One problem of a pasted import as a sentence. Field names and typed text stay as written. */
export function importProblemWords(problem: ImportProblem): string {
  const plain = { interpolation: { escapeValue: false } }
  switch (problem.id) {
    case 'notDocument': return t('pro.import.problems.notDocument')
    case 'noFormat': return t('pro.import.problems.noFormat')
    case 'noItems': return t('pro.import.problems.noItems')
    case 'otherFormat': return t('pro.import.problems.otherFormat', { format: problem.format, ...plain })
    case 'sourceDate': return t('pro.import.problems.sourceDate', { date: problem.date, ...plain })
    case 'notObject': return t('pro.import.problems.notObject', { index: problem.index })
    case 'noWhat': return t('pro.import.problems.noWhat', { index: problem.index })
    case 'unknownType': return t('pro.import.problems.unknownType', { index: problem.index, type: problem.type, ...plain })
    case 'ignored':
      // The names of the document's own fields, in quotes: a list of code, not of words.
      return t('pro.import.problems.ignored', { index: problem.index, fields: problem.fields.map((key) => `"${key}"`).join(', '), ...plain })
    case 'dateNotRead': return t('pro.import.problems.dateNotRead', { index: problem.index, field: problem.field, words: problem.words, ...plain })
    case 'statusNotRead': return t('pro.import.problems.statusNotRead', { index: problem.index, status: problem.status, ...plain })
  }
}
