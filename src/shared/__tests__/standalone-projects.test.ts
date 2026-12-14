import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  activeProjectTreeIds,
  combineLogbookClauses,
  customListAllowsStandalone,
  filterOutStandalone,
  isWritableStandaloneValue,
  standaloneEntryToWrite,
  standaloneProjectIdOfKey,
  standaloneProjectIds,
  standaloneProjectKey,
  type StandaloneCustomListFilter,
} from '../standalone-projects'
import { matchesCustomList } from '../custom-list-filter'

interface StandaloneFixture {
  inboxProjectId: number
  projects: Array<{ id: number; title: string; parent: number; archived?: boolean }>
  keys: Array<{ key: string; expect: number | null }>
  writable: Array<{ key: string; value: unknown; expect: boolean }>
  resolve: Array<{ name: string; entries: Record<string, unknown>; expect: number[] }>
  mark: Array<{ parentIsStandalone: boolean; want: boolean; expect: boolean | null }>
  descendants: Array<{ name: string; projectId: number; expect: number[] }>
  logbookClause: Array<{ name: string; standalone: number[]; workClause: string | null; expect: string | null }>
  customListAllows: Array<{
    name: string
    standalone: number[]
    projectId: number
    filter: StandaloneCustomListFilter
    expect: boolean
  }>
}

const fixture: StandaloneFixture = JSON.parse(
  readFileSync(join(__dirname, '../../../test-fixtures/cross-app-semantics-v1.json'), 'utf8'),
).standaloneProjects

const projects = fixture.projects.map((p) => ({
  id: p.id,
  parent_project_id: p.parent,
  is_archived: p.archived === true,
}))

describe('standaloneProjects cross-app contract (section 25)', () => {
  it('parses standalone.project.<id> keys', () => {
    for (const v of fixture.keys) {
      expect(standaloneProjectIdOfKey(v.key), v.key).toBe(v.expect)
    }
  })

  it('validates writable synced pref values', () => {
    for (const v of fixture.writable) {
      expect(isWritableStandaloneValue(v.key, v.value), `${v.key}=${JSON.stringify(v.value)}`).toBe(v.expect)
    }
  })

  it('resolves standalone projects with inheritance, overrides, Inbox, and cycles', () => {
    for (const v of fixture.resolve) {
      const actual = Array.from(
        standaloneProjectIds(projects, (id) => v.entries[standaloneProjectKey(id)], fixture.inboxProjectId),
      ).sort((a, b) => a - b)
      expect(actual, v.name).toEqual(v.expect)
    }
  })

  it('computes the minimal entry to write on toggle', () => {
    for (const v of fixture.mark) {
      expect(standaloneEntryToWrite(v.want, v.parentIsStandalone)).toBe(v.expect)
    }
  })

  it('rolls up active descendants and skips archived subtrees', () => {
    for (const v of fixture.descendants) {
      expect(activeProjectTreeIds(v.projectId, projects), v.name).toEqual(v.expect)
    }
  })

  it('builds combined Logbook server clauses', () => {
    for (const v of fixture.logbookClause) {
      expect(combineLogbookClauses(v.workClause, new Set(v.standalone)), v.name).toBe(v.expect)
    }
  })

  it('decides when a custom list allows tasks from a standalone project', () => {
    for (const v of fixture.customListAllows) {
      expect(customListAllowsStandalone(v.projectId, v.filter, new Set(v.standalone), projects), v.name).toBe(v.expect)
    }
  })

  it('integrates standalone filtering inside matchesCustomList', () => {
    const standalone = new Set([3])
    const task = { id: 10, project_id: 3, done: false, labels: [{ id: 7 }] }
    expect(matchesCustomList(task, {}, '2026-10-06', { standaloneProjectIds: standalone })).toBe(false)
    expect(matchesCustomList(task, { label_ids: [7] }, '2026-10-06', { standaloneProjectIds: standalone })).toBe(true)
    expect(matchesCustomList(task, { project_ids: [3] }, '2026-10-06', { standaloneProjectIds: standalone })).toBe(true)
    expect(matchesCustomList(task, { rule: 'labels = 7' }, '2026-10-06', { standaloneProjectIds: standalone })).toBe(true)
    expect(matchesCustomList(task, { rule: 'project != 9' }, '2026-10-06', { standaloneProjectIds: standalone })).toBe(false)
  })

  it('preserves nested subtasks whose parent is kept', () => {
    const standalone = new Set([3])
    const rows = [
      { id: 1, project_id: 2, parent: null as number | null },
      { id: 2, project_id: 3, parent: 1 },
      { id: 3, project_id: 3, parent: null as number | null },
    ]
    expect(filterOutStandalone(rows, standalone, (t) => t.parent).map((t) => t.id)).toEqual([1, 2])
    expect(filterOutStandalone(rows, standalone).map((t) => t.id)).toEqual([1])
  })
})
