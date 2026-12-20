import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  TOMBSTONE_MAX_AGE_MS,
  activeLists,
  appListToWire,
  compareRevision,
  documentFromLists,
  emptyCustomListDocument,
  encodeCustomListEnvelope,
  hasVicuMetadataMarker,
  mergeCustomListDocuments,
  nextRevision,
  normalizeDocument,
  normalizeWireList,
  parseCustomListEnvelope,
  pruneTombstones,
  wireToAppList,
  type CustomList,
  type CustomListSyncDocumentV1,
  type CustomListWire,
} from '../custom-list-protocol'

interface FixtureCorpus {
  empty: CustomListSyncDocumentV1
  populated: CustomListSyncDocumentV1
  deleted: CustomListSyncDocumentV1
  reordered: CustomListSyncDocumentV1
  malformed: string
  concurrent: {
    left_revision: { wall_time_ms: number; counter: number; device_id: string }
    right_revision: { wall_time_ms: number; counter: number; device_id: string }
    winner_device_id: string
  }
}

const fixtures = JSON.parse(readFileSync(
  join(process.cwd(), 'test-fixtures', 'custom-list-sync-v1.json'),
  'utf8',
)) as FixtureCorpus

const list = (id: string, name = id): CustomListWire => ({
  id,
  name,
  icon: '',
  filter: {
    project_ids: [],
    project_filter_mode: 'include',
    add_to_project_id: 0,
    sort_by: 'due_date',
    order_by: 'asc',
    due_date_filter: 'all',
    priority_filter: [],
    label_ids: [],
    include_done: false,
    include_today_all_projects: false,
  },
})

describe('custom-list carrier protocol', () => {
  it('accepts the shared empty, populated, deleted, reordered, malformed, and concurrent fixtures', () => {
    expect(activeLists(fixtures.empty)).toEqual([])
    expect(activeLists(fixtures.populated).map((entry) => entry.id)).toEqual(['list-a'])
    expect(activeLists(fixtures.deleted)).toEqual([])
    expect(activeLists(fixtures.reordered).map((entry) => entry.id)).toEqual(['list-b', 'list-a'])
    expect(parseCustomListEnvelope(fixtures.malformed).error).toBeTruthy()
    const winner = compareRevision(fixtures.concurrent.left_revision, fixtures.concurrent.right_revision) >= 0
      ? fixtures.concurrent.left_revision
      : fixtures.concurrent.right_revision
    expect(winner.device_id).toBe(fixtures.concurrent.winner_device_id)
  })

  it('round-trips unicode through the versioned envelope', () => {
    const source = documentFromLists([list('a', 'Mañana 🗂️')], 'desktop', 100)
    const parsed = parseCustomListEnvelope(encodeCustomListEnvelope(source))
    expect(parsed.error).toBeUndefined()
    expect(activeLists(parsed.document!)[0].name).toBe('Mañana 🗂️')
  })

  it('recognizes all Vicu metadata carriers', () => {
    expect(hasVicuMetadataMarker('<!-- vicu-custom-lists:v1:e30 -->')).toBe(true)
    expect(hasVicuMetadataMarker('<!-- vicu-routine:v1:e30 -->')).toBe(true)
    // Routine archive parts are hidden like every other metadata task (Quick View, search, counts).
    expect(hasVicuMetadataMarker('<!-- vicu-routine:archive:v1:e30 -->')).toBe(true)
    expect(hasVicuMetadataMarker('ordinary notes')).toBe(false)
  })

  it('reports an unknown version without decoding it', () => {
    const parsed = parseCustomListEnvelope('<!-- vicu-custom-lists:v2:e30 -->')
    expect(parsed.isCarrier).toBe(true)
    expect(parsed.version).toBe(2)
    expect(parsed.document).toBeUndefined()
  })

  it('merges UUID-distinct lists without name deduplication', () => {
    const left = documentFromLists([list('a', 'Work')], 'desktop', 100)
    const right = documentFromLists([list('b', 'Work')], 'android', 101)
    expect(activeLists(mergeCustomListDocuments(left, right)).map((entry) => entry.id).sort()).toEqual(['a', 'b'])
  })

  it('uses the newest per-list revision and keeps tombstones', () => {
    const left = documentFromLists([list('a', 'Old')], 'desktop', 100)
    const right = structuredClone(left)
    right.lists.a = { value: null, revision: nextRevision(right, 'android', 200) }
    const merged = mergeCustomListDocuments(left, right)
    expect(activeLists(merged)).toEqual([])
    expect(merged.lists.a.value).toBeNull()
  })

  it('normalizes an order winner by appending missing active IDs', () => {
    const left = documentFromLists([list('a')], 'desktop', 100)
    const right = documentFromLists([list('b')], 'android', 200)
    const merged = mergeCustomListDocuments(left, right)
    expect(activeLists(merged).map((entry) => entry.id)).toEqual(['b', 'a'])
  })

  it('breaks equal-time revisions by counter then device id', () => {
    const base = documentFromLists([list('a')], 'desktop', 100)
    const left = structuredClone(base) as CustomListSyncDocumentV1
    const right = structuredClone(base) as CustomListSyncDocumentV1
    left.lists.a = { value: list('a', 'Desktop'), revision: { wall_time_ms: 500, counter: 1, device_id: 'desktop' } }
    right.lists.a = { value: list('a', 'Android'), revision: { wall_time_ms: 500, counter: 1, device_id: 'mobile' } }
    expect(activeLists(mergeCustomListDocuments(left, right))[0].name).toBe('Android')
  })
})

describe('include_overdue', () => {
  it('stays absent when nobody set it, so lists are not rewritten on load', () => {
    const normalized = normalizeWireList(list('a'))
    expect('include_overdue' in normalized.filter).toBe(false)
    // The fixture's populated list has no flag either, and normalizing leaves it that way.
    for (const record of Object.values(fixtures.populated.lists)) {
      expect('include_overdue' in normalizeWireList(record.value!).filter).toBe(false)
    }
  })

  it('does not change the shared fixtures when they are normalized, so nothing is rewritten on load', () => {
    for (const document of [fixtures.populated, fixtures.reordered]) {
      const normalized = normalizeDocument(document)
      for (const [id, record] of Object.entries(document.lists)) {
        expect(normalized.lists[id].value).toEqual(record.value)
      }
      expect(JSON.stringify(normalizeDocument(normalized))).toBe(JSON.stringify(normalized))
    }
  })

  it('keeps an explicit true or false and drops anything that is not a boolean', () => {
    const withFlag = (value: unknown) => normalizeWireList({ ...list('a'), filter: { ...list('a').filter, include_overdue: value as boolean } })
    expect(withFlag(false).filter.include_overdue).toBe(false)
    expect(withFlag(true).filter.include_overdue).toBe(true)
    expect('include_overdue' in withFlag('yes').filter).toBe(false)
    expect('include_overdue' in withFlag(undefined).filter).toBe(false)
    expect('include_overdue' in withFlag(null).filter).toBe(false)
  })

  it('survives the envelope and a merge', () => {
    const lists = [{ ...list('a'), filter: { ...list('a').filter, include_overdue: false } }]
    const left = documentFromLists(lists, 'desktop', 100)
    const parsed = parseCustomListEnvelope(encodeCustomListEnvelope(left)).document!
    expect(activeLists(parsed)[0].filter.include_overdue).toBe(false)
    const merged = mergeCustomListDocuments(parsed, documentFromLists([list('b')], 'android', 50))
    expect(activeLists(merged).find((entry) => entry.id === 'a')!.filter.include_overdue).toBe(false)
  })
})

describe('unknown fields from a newer app', () => {
  const withUnknown = (): CustomListWire => ({
    ...list('a', 'Focus'),
    badge: 'beta',
    filter: {
      ...list('a').filter,
      include_overdue: false,
      due_in_days: 3,
      future_options: { nested: [1, 2, { deep: true }] },
    },
  })

  it('keeps them in list values and filters when normalizing', () => {
    const normalized = normalizeWireList(withUnknown())
    expect(normalized.badge).toBe('beta')
    expect(normalized.filter.due_in_days).toBe(3)
    expect(normalized.filter.future_options).toEqual({ nested: [1, 2, { deep: true }] })
    // Known fields are still normalized.
    expect(normalized.filter.priority_filter).toEqual([])
    expect(normalized.name).toBe('Focus')
  })

  it('does not let an unknown field shadow a known one', () => {
    const normalized = normalizeWireList({ ...list('a'), filter: { ...list('a').filter, due_date_filter: '' } })
    expect(normalized.filter.due_date_filter).toBe('all')
  })

  it('is idempotent and independent of the key order they arrived in', () => {
    const once = normalizeWireList(withUnknown())
    expect(JSON.stringify(normalizeWireList(once))).toBe(JSON.stringify(once))
    const reordered: CustomListWire = {
      badge: 'beta',
      ...list('a', 'Focus'),
      filter: { future_options: withUnknown().filter.future_options, due_in_days: 3, ...list('a').filter, include_overdue: false },
    }
    expect(JSON.stringify(normalizeWireList(reordered))).toBe(JSON.stringify(once))
  })

  it('round-trips through the envelope and a merge with another device', () => {
    const left = documentFromLists([withUnknown()], 'android', 100)
    const parsed = parseCustomListEnvelope(encodeCustomListEnvelope(left)).document!
    const merged = mergeCustomListDocuments(documentFromLists([list('b')], 'desktop', 50), parsed)
    const survivor = activeLists(merged).find((entry) => entry.id === 'a')!
    expect(survivor.badge).toBe('beta')
    expect(survivor.filter.due_in_days).toBe(3)
    expect(survivor.filter.future_options).toEqual({ nested: [1, 2, { deep: true }] })
    expect(survivor.filter.include_overdue).toBe(false)
  })

  it('keeps them through normalizeDocument, including the record-level revision', () => {
    const document = documentFromLists([withUnknown()], 'android', 100)
    const normalized = normalizeDocument(document)
    expect(normalized.lists.a.value!.filter.due_in_days).toBe(3)
    expect(normalized.lists.a.revision).toEqual(document.lists.a.revision)
  })

  it('keeps them between the synced value and the list the app stores in its config', () => {
    const stored = wireToAppList(normalizeWireList(withUnknown()))
    expect(stored.badge).toBe('beta')
    expect(stored.filter.due_in_days).toBe(3)
    expect(stored.filter.include_overdue).toBe(false)

    // And back again: the config copy is a lossless cache the sync metadata can be rebuilt from.
    const rebuilt = appListToWire(stored)
    expect(rebuilt).toEqual(normalizeWireList(withUnknown()))
  })

  it('keeps a hand-written list from before the flag unchanged', () => {
    const legacy: CustomList = {
      id: 'old',
      name: 'Old list',
      filter: { project_ids: [3], sort_by: 'due_date', order_by: 'asc', due_date_filter: 'this_week', priority_filter: [4] },
    }
    const wire = appListToWire(legacy)
    expect('include_overdue' in wire.filter).toBe(false)
    expect(wireToAppList(wire)).toEqual({
      id: 'old',
      name: 'Old list',
      filter: {
        project_ids: [3],
        project_filter_mode: 'include',
        add_to_project_id: 0,
        sort_by: 'due_date',
        order_by: 'asc',
        due_date_filter: 'this_week',
        priority_filter: [4],
        include_done: false,
        include_today_all_projects: false,
      },
    })
  })
})

describe('a document that has never been written to', () => {
  it('has an order older than any real one, so the order of another device wins the first sync', () => {
    for (const fresh of [emptyCustomListDocument('desktop'), documentFromLists([], 'desktop', 5_000)]) {
      expect(fresh.order.revision.wall_time_ms).toBe(0)
      expect(fresh.order.ids).toEqual([])
    }
  })

  it('keeps the remote order when merged with a remote that has one', () => {
    const remote = documentFromLists([list('a'), list('b')], 'android', 1_000)
    remote.order = { ids: ['b', 'a'], revision: { wall_time_ms: 2_000, counter: 0, device_id: 'android' } }
    const merged = mergeCustomListDocuments(emptyCustomListDocument('desktop'), remote)
    expect(merged.order.ids).toEqual(['b', 'a'])
    expect(activeLists(merged).map((entry) => entry.id)).toEqual(['b', 'a'])
    // Whichever side it is on.
    const flipped = mergeCustomListDocuments(remote, emptyCustomListDocument('desktop'))
    expect(activeLists(flipped).map((entry) => entry.id)).toEqual(['b', 'a'])
  })

  it('still stamps the order of lists that exist locally', () => {
    const local = documentFromLists([list('a')], 'desktop', 5_000)
    expect(local.order.revision.wall_time_ms).toBe(5_000)
  })
})

describe('pruneTombstones', () => {
  const DAY = 24 * 60 * 60 * 1000
  const now = 1_800_000_000_000

  function withTombstones(): CustomListSyncDocumentV1 {
    const document = documentFromLists([list('live')], 'desktop', now - 200 * DAY)
    document.lists.old = { value: null, revision: { wall_time_ms: now - 91 * DAY, counter: 0, device_id: 'desktop' } }
    document.lists.edge = { value: null, revision: { wall_time_ms: now - 90 * DAY, counter: 0, device_id: 'android' } }
    document.lists.recent = { value: null, revision: { wall_time_ms: now - 5 * DAY, counter: 0, device_id: 'android' } }
    return document
  }

  it('is 90 days', () => {
    expect(TOMBSTONE_MAX_AGE_MS).toBe(90 * DAY)
  })

  it('drops tombstones older than 90 days and keeps newer ones', () => {
    const pruned = pruneTombstones(withTombstones(), now)
    expect(Object.keys(pruned.lists).sort()).toEqual(['edge', 'live', 'recent'])
  })

  it('never drops a list that is still there, however old its revision', () => {
    const pruned = pruneTombstones(withTombstones(), now)
    expect(pruned.lists.live.value?.id).toBe('live')
    expect(activeLists(pruned).map((entry) => entry.id)).toEqual(['live'])
  })

  it('leaves the order alone and does not change its input', () => {
    const input = withTombstones()
    const before = JSON.stringify(input)
    const pruned = pruneTombstones(input, now)
    expect(JSON.stringify(input)).toBe(before)
    expect(pruned.order).toEqual(input.order)
  })

  it('returns an equal document when there is nothing to drop', () => {
    const document = documentFromLists([list('a')], 'desktop', now)
    expect(pruneTombstones(document, now)).toEqual(document)
  })
})

describe('collaboration and activity conditions (cross-app semantics 3.3)', () => {
  const withFilter = (extra: Record<string, unknown>) =>
    normalizeWireList({ ...list('a'), filter: { ...list('a').filter, ...extra } as CustomListWire['filter'] })

  it('are absent when nobody set them, so lists are not rewritten on load', () => {
    const filter = normalizeWireList(list('a')).filter
    for (const key of ['assigned', 'comments', 'shared_only', 'changed_within_days']) {
      expect(key in filter, key).toBe(false)
    }
  })

  it('keeps the values that are set', () => {
    const filter = withFilter({ assigned: 'me', comments: 'unread', shared_only: true, changed_within_days: 7 }).filter
    expect(filter).toMatchObject({ assigned: 'me', comments: 'unread', shared_only: true, changed_within_days: 7 })
  })

  it('keeps a string value from a newer app and drops empty or mistyped ones', () => {
    expect(withFilter({ assigned: 'team', comments: 'mentions' }).filter).toMatchObject({ assigned: 'team', comments: 'mentions' })
    const dropped = withFilter({ assigned: '', comments: 3, shared_only: false }).filter
    expect('assigned' in dropped).toBe(false)
    expect('comments' in dropped).toBe(false)
    expect('shared_only' in dropped).toBe(false)
  })

  it('writes changed_within_days only as a whole number of 1 or more', () => {
    for (const value of [0, -2, 1.5, '7', null]) {
      expect('changed_within_days' in withFilter({ changed_within_days: value }).filter, String(value)).toBe(false)
    }
    expect(withFilter({ changed_within_days: 1 }).filter.changed_within_days).toBe(1)
  })

  it('survive the envelope, a merge and the round trip through the app config', () => {
    const lists = [{ ...list('a'), filter: { ...list('a').filter, assigned: 'others', changed_within_days: 3 } }]
    const parsed = parseCustomListEnvelope(encodeCustomListEnvelope(documentFromLists(lists, 'desktop', 100))).document!
    const merged = mergeCustomListDocuments(parsed, documentFromLists([list('b')], 'android', 50))
    const synced = activeLists(merged).find((entry) => entry.id === 'a')!
    expect(synced.filter).toMatchObject({ assigned: 'others', changed_within_days: 3 })
    expect(appListToWire(wireToAppList(synced))).toEqual(synced)
  })
})

describe('color (cross-app semantics 3)', () => {
  it('stays absent when nobody set it, so lists are not rewritten on load', () => {
    const normalized = normalizeWireList(list('a'))
    expect('color' in normalized).toBe(false)
    for (const record of Object.values(fixtures.populated.lists)) {
      expect('color' in normalizeWireList(record.value!)).toBe(false)
    }
  })

  it('normalizes six-digit hex colours to lowercase with a leading hash and drops invalid values', () => {
    const withColor = (color: unknown) => normalizeWireList({ ...list('a'), color: color as string })
    expect(withColor('#e74c3c').color).toBe('#e74c3c')
    expect(withColor('#E74C3C').color).toBe('#e74c3c')
    expect(withColor('3498DB').color).toBe('#3498db')
    expect(withColor('  #1ABC9C ').color).toBe('#1abc9c')
    for (const bad of ['', '   ', '#', '#fff', '#80e74c3c', 'red', '##e74c3c', 123, null, undefined]) {
      expect('color' in withColor(bad), String(bad)).toBe(false)
    }
  })

  it('survives the envelope, a merge, and the app config round trip, and clears cleanly', () => {
    const colored = { ...list('a', 'Work'), color: '#E74C3C' }
    const left = documentFromLists([colored], 'desktop', 100)
    const parsed = parseCustomListEnvelope(encodeCustomListEnvelope(left)).document!
    const merged = mergeCustomListDocuments(parsed, documentFromLists([list('b')], 'android', 50))
    const synced = activeLists(merged).find((entry) => entry.id === 'a')!
    expect(synced.color).toBe('#e74c3c')

    const appList = wireToAppList(synced)
    expect(appList.color).toBe('#e74c3c')
    expect(appListToWire(appList)).toEqual(synced)

    const cleared = appListToWire({ ...appList, color: '' })
    expect('color' in cleared).toBe(false)
    expect('color' in wireToAppList(cleared)).toBe(false)
  })
})

describe('subprojects, categories and subtasks (cross-app semantics 3.2)', () => {
  it('omits defaults when unset so existing lists are not rewritten', () => {
    const normalized = normalizeWireList(list('a'))
    expect('include_subprojects' in normalized.filter).toBe(false)
    expect('category_ids' in normalized.filter).toBe(false)
    expect('category_filter_mode' in normalized.filter).toBe(false)
    expect('exclude_subtasks' in normalized.filter).toBe(false)
  })

  it('normalizes and round-trips include_subprojects, category_ids, category_filter_mode and exclude_subtasks', () => {
    const raw = {
      ...list('a', 'Main Work'),
      filter: {
        ...list('a').filter,
        project_ids: [10],
        include_subprojects: true,
        category_ids: ['work', 'work', '', '  '],
        category_filter_mode: 'exclude' as const,
        exclude_subtasks: true,
      },
    }
    const normalized = normalizeWireList(raw)
    expect(normalized.filter.include_subprojects).toBe(true)
    expect(normalized.filter.category_ids).toEqual(['work'])
    expect(normalized.filter.category_filter_mode).toBe('exclude')
    expect(normalized.filter.exclude_subtasks).toBe(true)

    const parsed = parseCustomListEnvelope(encodeCustomListEnvelope(documentFromLists([normalized], 'desktop', 100))).document!
    const synced = activeLists(parsed)[0]
    expect(synced.filter).toMatchObject({
      include_subprojects: true,
      category_ids: ['work'],
      category_filter_mode: 'exclude',
      exclude_subtasks: true,
    })
    expect(appListToWire(wireToAppList(synced))).toEqual(synced)

    // category_filter_mode is omitted when include (default) or when category_ids is empty
    const includeMode = normalizeWireList({
      ...raw,
      filter: { ...raw.filter, category_filter_mode: 'include' },
    })
    expect('category_filter_mode' in includeMode.filter).toBe(false)
    const emptyCategories = normalizeWireList({
      ...raw,
      filter: { ...raw.filter, category_ids: [], category_filter_mode: 'exclude' },
    })
    expect('category_ids' in emptyCategories.filter).toBe(false)
    expect('category_filter_mode' in emptyCategories.filter).toBe(false)
  })
})

describe('blocked and blockers_first (sections 3.2 and 3.6)', () => {
  it('keeps a blocked value, a newer one too, and writes blockers_first only when on', () => {
    const base = list('a')
    expect(normalizeWireList({ ...base, filter: { ...base.filter, blocked: 'hide', blockers_first: true } }).filter)
      .toMatchObject({ blocked: 'hide', blockers_first: true })
    expect(normalizeWireList({ ...base, filter: { ...base.filter, blocked: 'sometimes' } }).filter.blocked).toBe('sometimes')
    const off = normalizeWireList({ ...base, filter: { ...base.filter, blocked: '', blockers_first: false } }).filter
    expect('blocked' in off).toBe(false)
    expect('blockers_first' in off).toBe(false)
  })
})
