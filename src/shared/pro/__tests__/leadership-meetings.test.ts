import { describe, expect, it } from 'vitest'
import { emptyLedger, remapLedgerTaskId, setLedgerRecord, type LeadershipMeetingValue } from '../ledger'
import {
  emptyPrep,
  exportMeetingDocument,
  isoWeekNumber,
  leadershipMeetingsOf,
  prepKeyOf,
  promoteTopicToStanding,
  resolveMeetingWeek,
  shiftWeek,
  withActionAdded,
  withDecisionAdded,
  withStandingState,
  withTopicAdded,
} from '../leadership-meetings'

const sampleMeeting = (): LeadershipMeetingValue => ({
  name: 'Plant Leadership',
  schedule: 'Mondays · 09:00',
  group_label: 7,
  chapters: [
    {
      id: 'ch1',
      title: 'Safety & Gemba',
      minutes: 10,
      standing: [{ id: 'st1', title: 'Near-misses & red tags', live: null }],
    },
    {
      id: 'ch2',
      title: 'Operations',
      minutes: 15,
      standing: [{ id: 'st2', title: 'Standard Work deviations', live: 'deviations' }],
    },
  ],
})

describe('Leadership Meetings prep, live capture, and export', () => {
  it('computes deterministic week keys and ISO week numbers', () => {
    expect(isoWeekNumber('2026-12-01')).toBe(49)
    expect(prepKeyOf('m1', '2026-12-02')).toBe('m1:2026-11-30')
    expect(shiftWeek('2026-12-02', 1)).toBe('2026-12-07')
    expect(shiftWeek('2026-12-02', -1)).toBe('2026-11-23')
  })

  it('resolves template chapters, last-week notes, ad-hoc topics, decisions, and actions', () => {
    const meeting = sampleMeeting()
    const prevPrep = withStandingState(emptyPrep('m1', '2026-11-23'), 'st1', {
      notes: '0 recordables last week',
      ready: true,
    })

    let prep = emptyPrep('m1', '2026-11-30')
    prep = withStandingState(prep, 'st1', {
      notes: '1 near-miss in Packaging',
      private_note: 'Follow up privately with Elena',
      ready: true,
      discussed: true,
    })
    prep = withTopicAdded(prep, {
      id: 'tp1',
      chapter_id: 'ch2',
      title: 'Approve 2 spare scanners',
      kind: 'decision',
      notes: '$1.4k maintenance reserve',
      ready: true,
      discussed: true,
    })
    prep = withDecisionAdded(prep, {
      id: 'dec1',
      chapter_id: 'ch2',
      text: 'Approved 2 spare scanners',
      at: '2026-11-30T09:15:00Z',
    })
    prep = withActionAdded(prep, {
      id: 'act1',
      chapter_id: 'ch2',
      title: 'Order Zebra scanners',
      owner: '$Jan',
      due: '2026-12-04',
      task_id: -3,
      at: '2026-11-30T09:16:00Z',
    })

    const resolved = resolveMeetingWeek({ id: 'm1', value: meeting }, '2026-12-01', prep, prevPrep)
    expect(resolved.readiness).toEqual({ ready: 2, total: 3 })
    expect(resolved.chapters[0].topics[0].lastWeekNotes).toBe('0 recordables last week')
    expect(resolved.chapters[1].topics).toHaveLength(2)
    expect(resolved.decisions).toHaveLength(1)
    expect(resolved.actions).toHaveLength(1)

    // Agenda export excludes private notes by default
    const agenda = exportMeetingDocument(resolved, {
      kind: 'agenda',
      includeNotes: true,
      includeTimeboxes: true,
      includePrivate: false,
      weekLabel: 'W49',
      labels: { agenda: 'Agenda', minutes: 'Minutes', decisions: 'Decisions', actions: 'Actions', privatePrefix: 'Private', duePrefix: 'due' },
    })
    expect(agenda.markdown).toContain('## 1. Safety & Gemba (10m)')
    expect(agenda.filename).toMatch(/^plant-leadership-\d{4}-\d{2}-\d{2}-agenda\.md$/)
    expect(agenda.markdown).toContain('1 near-miss in Packaging')
    expect(agenda.markdown).not.toContain('Follow up privately with Elena')
    expect(agenda.html).toContain('<strong>Near-misses &amp; red tags</strong>')

    // Minutes export includes decisions & actions summary and private notes when opted in
    const minutes = exportMeetingDocument(resolved, {
      kind: 'minutes',
      includeNotes: true,
      includeTimeboxes: false,
      includePrivate: true,
      weekLabel: 'W49',
      labels: { agenda: 'Agenda', minutes: 'Minutes', decisions: 'Decisions', actions: 'Actions', privatePrefix: 'Private', duePrefix: 'due' },
    })
    expect(minutes.markdown).toContain('## Decisions')
    expect(minutes.markdown).toContain('Approved 2 spare scanners')
    expect(minutes.markdown).toContain('**$Jan** — Order Zebra scanners')
    expect(minutes.markdown).toContain('Follow up privately with Elena')
    // Decisions and actions are summarized once at the top, not duplicated under chapters.
    expect(minutes.markdown.match(/Approved 2 spare scanners/g)).toHaveLength(1)
    expect(minutes.markdown.match(/Order Zebra scanners/g)).toHaveLength(1)

    // Multi-line notes preserve breaks in HTML and indent continuations in Markdown.
    const multiPrep = withStandingState(prep, 'st1', {
      notes: 'Line one\nLine two',
      ready: true,
    })
    const multiAgenda = exportMeetingDocument(
      resolveMeetingWeek({ id: 'm1', value: meeting }, '2026-12-01', multiPrep, prevPrep),
      {
        kind: 'agenda',
        includeNotes: true,
        includeTimeboxes: false,
        includePrivate: false,
        weekLabel: 'W49',
        labels: { agenda: 'Agenda', minutes: 'Minutes', decisions: 'Decisions', actions: 'Actions', privatePrefix: 'Private', duePrefix: 'due' },
      },
    )
    expect(multiAgenda.html).toContain('Line one<br/>Line two')
    expect(multiAgenda.markdown).toContain('  - Line one\n    Line two')

    // Orphaned topics from removed chapters do not count toward readiness.
    const orphanPrep = withTopicAdded(prep, {
      id: 'orphan1',
      chapter_id: 'removed-chapter',
      title: 'Stale topic',
      ready: false,
    })
    expect(resolveMeetingWeek({ id: 'm1', value: meeting }, '2026-12-01', orphanPrep, prevPrep).readiness).toEqual({ ready: 2, total: 3 })

    // Promoting an ad-hoc topic moves it into the template and preserves its notes
    const russian = exportMeetingDocument(
      resolveMeetingWeek({ id: 'm1', value: { ...meeting, name: 'Планёрка команды' } }, '2026-12-01', prep, prevPrep),
      {
        kind: 'minutes',
        includeNotes: false,
        includeTimeboxes: false,
        includePrivate: false,
        weekLabel: 'W49',
        labels: { agenda: 'Agenda', minutes: 'Minutes', decisions: 'Decisions', actions: 'Actions', privatePrefix: 'Private', duePrefix: 'due' },
      },
    )
    expect(russian.filename).toMatch(/^планёрка-команды-\d{4}-\d{2}-\d{2}-minutes\.md$/)

    const decomposed = exportMeetingDocument(
      resolveMeetingWeek({ id: 'm1', value: { ...meeting, name: 'Cafe\u0301 & काम' } }, '2026-12-01', prep, prevPrep),
      {
        kind: 'agenda',
        includeNotes: false,
        includeTimeboxes: false,
        includePrivate: false,
        weekLabel: 'W49',
        labels: { agenda: 'Agenda', minutes: 'Minutes', decisions: 'Decisions', actions: 'Actions', privatePrefix: 'Private', duePrefix: 'due' },
      },
    )
    expect(decomposed.filename).toMatch(/^café-काम-\d{4}-\d{2}-\d{2}-agenda\.md$/)
    const promoted = promoteTopicToStanding(meeting, prep, 'tp1', 'st3')
    expect(promoted).not.toBeNull()
    expect(promoted!.meeting.chapters[1].standing.map((s) => s.id)).toEqual(['st2', 'st3'])
    expect(promoted!.prep.topics).toHaveLength(0)
    expect(promoted!.prep.standing_state?.st3?.notes).toBe('$1.4k maintenance reserve')

    // Remapping offline task id updates prep action task_id
    let ledger = setLedgerRecord(emptyLedger(), 'leadership_meetings', 'm1', meeting, 'dev', 100)
    ledger = setLedgerRecord(ledger, 'meeting_preps', prepKeyOf('m1', '2026-11-30'), prep, 'dev', 101)
    expect(leadershipMeetingsOf(ledger)).toHaveLength(1)
    const remapped = remapLedgerTaskId(ledger, -3, 99)
    expect(remapped.meeting_preps['m1:2026-11-30']?.value?.actions?.[0]?.task_id).toBe(99)
  })
})
