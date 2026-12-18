import { describe, expect, it } from 'vitest'
import { importProblemText, readImport, type ImportProblem } from '../../../../shared/pro/import'
import { importProblemWords } from '../import-words'

// Contract section 28: the catalog's English for an import problem is the reader's own English.

const PROBLEMS: ImportProblem[] = [
  { id: 'notDocument' }, { id: 'noFormat' }, { id: 'noItems' },
  { id: 'otherFormat', format: 'vicu-import/2' }, { id: 'sourceDate', date: 'the 40th' },
  { id: 'notObject', index: 2 }, { id: 'noWhat', index: 3 }, { id: 'unknownType', index: 4, type: 'R&D <x>' },
  { id: 'ignored', index: 5, fields: ['colour', 'size'] }, { id: 'dateNotRead', index: 6, field: 'new_due', words: 'someday' },
  { id: 'statusNotRead', index: 7, status: 'meh' },
]

describe('an import problem in English equals the reader', () => {
  it('every problem', () => {
    for (const problem of PROBLEMS) expect(importProblemWords(problem)).toBe(importProblemText(problem))
  })

  it('what the reader reports for real documents', () => {
    const documents = [
      'not json at all',
      '{"items":[]}',
      JSON.stringify({ format: 'vicu-import/2', source: { date: 'the 40th' }, items: [
        3,
        { type: 'nonsense', what: 'x' },
        { type: 'promise', what: 'Send the plan', due: 'someday', colour: 'red' },
        { type: 'update', id: '4', status: 'meh' },
        { type: 'action' },
      ] }),
    ]
    let seen = 0
    for (const text of documents) {
      const read = readImport(text, '2026-11-12')
      expect(read.details.length).toBe(read.problems.length)
      read.details.forEach((detail, index) => {
        seen++
        expect(importProblemWords(detail)).toBe(read.problems[index])
      })
    }
    expect(seen).toBeGreaterThan(6)
  })
})
