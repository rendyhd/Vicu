/**
 * Leadership Meetings (Pro · Work mode): multiple distinct weekly meetings, each with its own
 * chaptered template, every-week standing topics, ad-hoc weekly prep topics, seamless in-meeting
 * capture (topics, decisions, actions), and clean Agenda / Minutes export.
 *
 * Only imports its siblings so every tsconfig can include it.
 */
import { addLocalDays, type LocalDate } from '../due-dates'
import {
  recordValue,
  type LeadershipChapter,
  type LeadershipMeetingValue,
  type LeadershipStandingTopic,
  type MeetingPrepAction,
  type MeetingPrepDecision,
  type MeetingPrepTopic,
  type MeetingPrepValue,
  type MeetingStandingState,
  type MeetingTopicKind,
  type ProLedger,
} from './ledger'
import { weekStartMonday } from './standard-work'

export interface LeadershipMeetingItem {
  id: string
  value: LeadershipMeetingValue
}

export interface ResolvedTopic {
  id: string
  chapterId: string
  standing: boolean
  title: string
  kind: MeetingTopicKind | null
  live: LeadershipStandingTopic['live']
  notes: string
  privateNote: string
  lastWeekNotes: string
  ready: boolean
  discussed: boolean
  source: string | null
}

export interface ResolvedChapter {
  id: string
  title: string
  minutes: number | null
  topics: ResolvedTopic[]
  decisions: MeetingPrepDecision[]
  actions: MeetingPrepAction[]
}

export interface ResolvedMeetingWeek {
  meeting: LeadershipMeetingItem
  week: LocalDate
  chapters: ResolvedChapter[]
  decisions: MeetingPrepDecision[]
  actions: MeetingPrepAction[]
  readiness: { ready: number; total: number }
}

export interface MeetingExportOptions {
  kind: 'agenda' | 'minutes'
  includeNotes: boolean
  includeTimeboxes: boolean
  includePrivate: boolean
  weekLabel: string
  labels: {
    agenda: string
    minutes: string
    decisions: string
    actions: string
    privatePrefix: string
    duePrefix: string
  }
}

export interface ExportedMeetingDocument {
  text: string
  html: string
  markdown: string
  filename: string
}

/** Deterministic key for one meeting's prep sheet in one week (`<meetingId>:<monday>`). */
export function prepKeyOf(meetingId: string, week: LocalDate): string {
  return `${meetingId}:${weekStartMonday(week)}`
}

export function shiftWeek(week: LocalDate, deltaWeeks: number): LocalDate {
  return addLocalDays(weekStartMonday(week), deltaWeeks * 7)
}

/** ISO 8601 week number (1..53) for a local calendar date. */
export function isoWeekNumber(day: LocalDate): number {
  const [y, m, d] = day.split('-').map(Number)
  const utc = new Date(Date.UTC(y, m - 1, d))
  const dayNum = utc.getUTCDay() || 7
  utc.setUTCDate(utc.getUTCDate() + 4 - dayNum)
  const yearStart = new Date(Date.UTC(utc.getUTCFullYear(), 0, 1))
  return Math.ceil((((utc.getTime() - yearStart.getTime()) / 86400000) + 1) / 7)
}

export function leadershipMeetingsOf(ledger: ProLedger | null | undefined): LeadershipMeetingItem[] {
  const items: LeadershipMeetingItem[] = []
  for (const id of Object.keys(ledger?.leadership_meetings ?? {})) {
    const value = recordValue(ledger?.leadership_meetings, id)
    if (!value || typeof value.name !== 'string') continue
    items.push({ id, value })
  }
  return items.sort((a, b) => {
    const oa = a.value.order ?? Number.MAX_SAFE_INTEGER
    const ob = b.value.order ?? Number.MAX_SAFE_INTEGER
    if (oa !== ob) return oa - ob
    const na = a.value.name.toLowerCase()
    const nb = b.value.name.toLowerCase()
    return na < nb ? -1 : na > nb ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0
  })
}

export function prepOf(
  ledger: ProLedger | null | undefined,
  meetingId: string,
  week: LocalDate,
): MeetingPrepValue | null {
  return recordValue(ledger?.meeting_preps, prepKeyOf(meetingId, week))
}

export function emptyPrep(meetingId: string, week: LocalDate): MeetingPrepValue {
  return {
    meeting_id: meetingId,
    week: weekStartMonday(week),
    standing_state: {},
    topics: [],
    decisions: [],
    actions: [],
  }
}

export function meetingReadiness(
  meeting: LeadershipMeetingValue,
  prep: MeetingPrepValue | null | undefined,
): { ready: number; total: number } {
  let total = 0
  let ready = 0
  const standingState = prep?.standing_state ?? {}
  for (const chapter of meeting.chapters ?? []) {
    for (const topic of chapter.standing ?? []) {
      total++
      if (standingState[topic.id]?.ready === true) ready++
    }
  }
  for (const topic of prep?.topics ?? []) {
    total++
    if (topic.ready === true) ready++
  }
  return { ready, total }
}

/** Merges a meeting's template chapters with this week's prep state and last week's notes. */
export function resolveMeetingWeek(
  meeting: LeadershipMeetingItem,
  week: LocalDate,
  prep: MeetingPrepValue | null | undefined,
  prevPrep: MeetingPrepValue | null | undefined,
): ResolvedMeetingWeek {
  const monday = weekStartMonday(week)
  const standingState = prep?.standing_state ?? {}
  const prevStanding = prevPrep?.standing_state ?? {}
  const adhocTopics = prep?.topics ?? []
  const decisions = prep?.decisions ?? []
  const actions = prep?.actions ?? []

  const chapters: ResolvedChapter[] = (meeting.value.chapters ?? []).map((chapter) => {
    const topics: ResolvedTopic[] = []
    for (const item of chapter.standing ?? []) {
      const st = standingState[item.id]
      topics.push({
        id: item.id,
        chapterId: chapter.id,
        standing: true,
        title: item.title,
        kind: null,
        live: item.live ?? null,
        notes: st?.notes ?? '',
        privateNote: st?.private_note ?? '',
        lastWeekNotes: prevStanding[item.id]?.notes ?? '',
        ready: st?.ready === true,
        discussed: st?.discussed === true,
        source: null,
      })
    }
    for (const item of adhocTopics) {
      if (item.chapter_id !== chapter.id) continue
      topics.push({
        id: item.id,
        chapterId: chapter.id,
        standing: false,
        title: item.title,
        kind: (item.kind as MeetingTopicKind | undefined) ?? 'discuss',
        live: null,
        notes: item.notes ?? '',
        privateNote: item.private_note ?? '',
        lastWeekNotes: '',
        ready: item.ready === true,
        discussed: item.discussed === true,
        source: item.source ?? null,
      })
    }
    return {
      id: chapter.id,
      title: chapter.title,
      minutes: typeof chapter.minutes === 'number' && chapter.minutes > 0 ? chapter.minutes : null,
      topics,
      decisions: decisions.filter((d) => d.chapter_id === chapter.id),
      actions: actions.filter((a) => a.chapter_id === chapter.id),
    }
  })

  return {
    meeting,
    week: monday,
    chapters,
    decisions,
    actions,
    readiness: meetingReadiness(meeting.value, prep),
  }
}

// --- Pure Updaters -----------------------------------------------------------------------------

export function withStandingState(
  prep: MeetingPrepValue,
  standingId: string,
  patch: Partial<MeetingStandingState>,
): MeetingPrepValue {
  const prev = prep.standing_state?.[standingId] ?? {}
  return {
    ...prep,
    standing_state: {
      ...(prep.standing_state ?? {}),
      [standingId]: { ...prev, ...patch },
    },
  }
}

export function withTopicAdded(prep: MeetingPrepValue, topic: MeetingPrepTopic): MeetingPrepValue {
  return { ...prep, topics: [...(prep.topics ?? []), topic] }
}

export function withTopicUpdated(
  prep: MeetingPrepValue,
  topicId: string,
  patch: Partial<MeetingPrepTopic>,
): MeetingPrepValue {
  return {
    ...prep,
    topics: (prep.topics ?? []).map((topic) => (topic.id === topicId ? { ...topic, ...patch } : topic)),
  }
}

export function withTopicRemoved(prep: MeetingPrepValue, topicId: string): MeetingPrepValue {
  return { ...prep, topics: (prep.topics ?? []).filter((topic) => topic.id !== topicId) }
}

export function withDecisionAdded(prep: MeetingPrepValue, decision: MeetingPrepDecision): MeetingPrepValue {
  return { ...prep, decisions: [...(prep.decisions ?? []), decision] }
}

export function withDecisionRemoved(prep: MeetingPrepValue, decisionId: string): MeetingPrepValue {
  return { ...prep, decisions: (prep.decisions ?? []).filter((d) => d.id !== decisionId) }
}

export function withActionAdded(prep: MeetingPrepValue, action: MeetingPrepAction): MeetingPrepValue {
  return { ...prep, actions: [...(prep.actions ?? []), action] }
}

export function withActionRemoved(prep: MeetingPrepValue, actionId: string): MeetingPrepValue {
  return { ...prep, actions: (prep.actions ?? []).filter((a) => a.id !== actionId) }
}

/** Promotes a one-off topic into the meeting template's standing topics for its chapter. */
export function promoteTopicToStanding(
  meeting: LeadershipMeetingValue,
  prep: MeetingPrepValue,
  topicId: string,
  newStandingId: string,
): { meeting: LeadershipMeetingValue; prep: MeetingPrepValue } | null {
  const found = (prep.topics ?? []).find((t) => t.id === topicId)
  if (!found) return null
  const chapters: LeadershipChapter[] = (meeting.chapters ?? []).map((ch) =>
    ch.id === found.chapter_id
      ? { ...ch, standing: [...(ch.standing ?? []), { id: newStandingId, title: found.title, live: null }] }
      : ch,
  )
  const nextPrep = withStandingState(withTopicRemoved(prep, topicId), newStandingId, {
    notes: found.notes ?? '',
    private_note: found.private_note ?? '',
    ready: found.ready === true,
    discussed: found.discussed === true,
  })
  return { meeting: { ...meeting, chapters }, prep: nextPrep }
}

// --- Export Renderers (Markdown, Plain Text, Rich HTML) ----------------------------------------

function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

function slug(name: string): string {
  return name.normalize('NFC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'meeting'
}

export function printableMeetingHtml(title: string, bodyHtml: string): string {
  return `<!DOCTYPE html><html><head><meta charset="utf-8"/><title>${escapeHtml(title)}</title><style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; color: #18181b; max-width: 720px; margin: 32px auto; padding: 0 20px; line-height: 1.5; font-size: 13px; }
    h1 { font-size: 20px; margin: 0 0 4px; }
    h2 { font-size: 14px; text-transform: uppercase; letter-spacing: 0.04em; color: #52525b; border-bottom: 1px solid #e4e4e7; padding-bottom: 4px; margin: 22px 0 8px; }
    p { color: #52525b; margin: 0 0 12px; }
    ul { margin: 0; padding-left: 20px; }
    li { margin-bottom: 6px; }
  </style></head><body>${bodyHtml}</body></html>`
}

export function exportMeetingDocument(
  resolved: ResolvedMeetingWeek,
  options: MeetingExportOptions,
): ExportedMeetingDocument {
  const isMinutes = options.kind === 'minutes'
  const docLabel = isMinutes ? options.labels.minutes : options.labels.agenda
  const titleLine = `${resolved.meeting.value.name} — ${docLabel} (${options.weekLabel})`
  const schedule = resolved.meeting.value.schedule?.trim() || ''

  const md: string[] = [`# ${titleLine}`]
  const txt: string[] = [titleLine]
  const html: string[] = [
    `<h1>${escapeHtml(titleLine)}</h1>`,
  ]
  if (schedule) {
    md.push(schedule, '')
    txt.push(schedule, '')
    html.push(`<p>${escapeHtml(schedule)}</p>`)
  } else {
    md.push('')
    txt.push('')
  }

  if (isMinutes && resolved.decisions.length > 0) {
    md.push(`## ${options.labels.decisions}`)
    txt.push(options.labels.decisions.toUpperCase())
    html.push(`<h2>${escapeHtml(options.labels.decisions)}</h2><ul>`)
    for (const d of resolved.decisions) {
      md.push(`- ${d.text}`)
      txt.push(`• ${d.text}`)
      html.push(`<li>${escapeHtml(d.text)}</li>`)
    }
    md.push('')
    txt.push('')
    html.push('</ul>')
  }

  if (isMinutes && resolved.actions.length > 0) {
    md.push(`## ${options.labels.actions}`)
    txt.push(options.labels.actions.toUpperCase())
    html.push(`<h2>${escapeHtml(options.labels.actions)}</h2><ul>`)
    for (const a of resolved.actions) {
      const owner = a.owner ? `${a.owner} — ` : ''
      const due = a.due ? ` (${options.labels.duePrefix} ${a.due})` : ''
      md.push(`- [ ] ${a.owner ? `**${a.owner}** — ` : ''}${a.title}${a.due ? ` *(${options.labels.duePrefix} ${a.due})*` : ''}`)
      txt.push(`• ${owner}${a.title}${due}`)
      html.push(`<li>${a.owner ? `<strong>${escapeHtml(a.owner)}</strong> — ` : ''}${escapeHtml(a.title)}${due ? ` <em>${escapeHtml(due)}</em>` : ''}</li>`)
    }
    md.push('')
    txt.push('')
    html.push('</ul>')
  }

  resolved.chapters.forEach((chapter, index) => {
    const time = options.includeTimeboxes && chapter.minutes ? ` (${chapter.minutes}m)` : ''
    const heading = `${index + 1}. ${chapter.title}${time}`
    md.push(`## ${heading}`)
    txt.push(heading)
    html.push(`<h2>${escapeHtml(heading)}</h2><ul>`)

    for (const topic of chapter.topics) {
      const check = isMinutes ? (topic.discussed ? '[x] ' : '[ ] ') : ''
      const tag = !topic.standing && topic.kind ? ` [${topic.kind}]` : ''
      md.push(`- ${check}**${topic.title}**${tag}`)
      txt.push(`  • ${topic.title}${tag}`)
      let li = `<li><strong>${escapeHtml(topic.title)}</strong>${tag ? ` ${escapeHtml(tag)}` : ''}`
      if (options.includeNotes && topic.notes.trim()) {
        md.push(`  - ${topic.notes.trim()}`)
        txt.push(`    ${topic.notes.trim()}`)
        li += `<br/><span>${escapeHtml(topic.notes.trim())}</span>`
      }
      if (options.includePrivate && topic.privateNote.trim()) {
        md.push(`  - *(${options.labels.privatePrefix})* ${topic.privateNote.trim()}`)
        txt.push(`    (${options.labels.privatePrefix}) ${topic.privateNote.trim()}`)
        li += `<br/><em>(${escapeHtml(options.labels.privatePrefix)}) ${escapeHtml(topic.privateNote.trim())}</em>`
      }
      li += '</li>'
      html.push(li)
    }

    if (isMinutes) {
      for (const d of chapter.decisions) {
        md.push(`- **${options.labels.decisions}:** ${d.text}`)
        txt.push(`  [${options.labels.decisions}] ${d.text}`)
        html.push(`<li><strong>${escapeHtml(options.labels.decisions)}:</strong> ${escapeHtml(d.text)}</li>`)
      }
      for (const a of chapter.actions) {
        const owner = a.owner ? `${a.owner} — ` : ''
        const due = a.due ? ` (${a.due})` : ''
        md.push(`- **${options.labels.actions}:** ${owner}${a.title}${due}`)
        txt.push(`  [${options.labels.actions}] ${owner}${a.title}${due}`)
        html.push(`<li><strong>${escapeHtml(options.labels.actions)}:</strong> ${escapeHtml(owner + a.title + due)}</li>`)
      }
    }

    md.push('')
    txt.push('')
    html.push('</ul>')
  })

  return {
    text: txt.join('\n').trim(),
    html: html.join(''),
    markdown: md.join('\n').trim(),
    filename: `${slug(resolved.meeting.value.name)}-${resolved.week}-${options.kind}.md`,
  }
}
