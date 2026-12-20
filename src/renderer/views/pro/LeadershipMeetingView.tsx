import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, Download, Pencil, Plus, Trash2 } from 'lucide-react'
import { ReadingScroll } from '@/components/layout/ReadingScroll'
import { Checkbox } from '@/components/shared/Checkbox'
import { Button } from '@/components/shared/Button'
import { ProOffNotice } from '@/components/pro/ProOffNotice'
import { LeadershipMeetingDialog } from '@/components/pro/LeadershipMeetingDialog'
import { MeetingExportDialog } from '@/components/pro/MeetingExportDialog'
import { useLeadershipMeetings, useLeadershipMeetingWeek } from '@/hooks/use-leadership-meetings'
import { useStandardWork } from '@/hooks/use-standard-work'
import { useGroups } from '@/hooks/use-groups'
import { usePortfolio } from '@/hooks/use-portfolio'
import { newLedgerId } from '@/hooks/use-pro-ledger'
import { toast } from '@/stores/toast-store'
import { cn } from '@/lib/cn'
import { weekStartMonday } from '../../../shared/pro/standard-work'
import {
  isoWeekNumber,
  shiftWeek,
  type ResolvedTopic,
} from '../../../shared/pro/leadership-meetings'
import type {
  LeadershipLiveKind,
  MeetingTopicKind,
} from '../../../shared/pro/ledger'
import { toLocalDate, type LocalDate } from '../../../shared/due-dates'

type MeetingTab = 'prep' | 'run' | 'template'
type CaptureKind = 'action' | 'decision' | 'topic'

const INPUT = 'rounded-control border border-border bg-bg-page px-2.5 py-1.5 text-meta text-text focus:border-accent-blue focus:outline-none'

/**
 * A single Leadership Meeting page (Pro · Work mode):
 * - Prepare: chaptered weekly prep with flat topic rows that open into a card on click
 * - Run & Capture: same calm chapter list + grounded bottom capture bar for Actions, Decisions, Topics
 * - Template: manage chapters and every-week standing topics
 */
export function LeadershipMeetingView() {
  const { meetingId } = useParams({ from: '/leadership-meeting/$meetingId' })
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [week, setWeek] = useState<LocalDate>(() => weekStartMonday(toLocalDate(new Date())))
  const [tab, setTab] = useState<MeetingTab>('prep')
  const [openTopicId, setOpenTopicId] = useState<string | null>(null)
  const [peekLastWeekId, setPeekLastWeekId] = useState<string | null>(null)
  const [addingTopicChId, setAddingTopicChId] = useState<string | null>(null)
  const [newTopicTitle, setNewTopicTitle] = useState('')
  const [newTopicKind, setNewTopicKind] = useState<MeetingTopicKind>('discuss')
  const [editingMeta, setEditingMeta] = useState(false)
  const [exporting, setExporting] = useState(false)

  // Live capture bar state
  const [captureKind, setCaptureKind] = useState<CaptureKind>('action')
  const [captureChapterId, setCaptureChapterId] = useState<string>('')
  const [captureInput, setCaptureInput] = useState('')
  const [capturing, setCapturing] = useState(false)
  const captureInputRef = useRef<HTMLInputElement>(null)

  // Template builder drafts
  const [standingDrafts, setStandingDrafts] = useState<Record<string, string>>({})
  const [standingLiveDrafts, setStandingLiveDrafts] = useState<Record<string, string>>({})
  const [newChapterTitle, setNewChapterTitle] = useState('')
  const [newChapterMinutes, setNewChapterMinutes] = useState('15')

  // Local buffered drafts for topic notes & private notes so typing does not race per-keystroke IPC.
  type PendingNoteWrite = { standing: boolean; topicId: string; patch: { notes?: string; private_note?: string } }
  const [noteDrafts, setNoteDrafts] = useState<Record<string, { notes?: string; privateNote?: string }>>({})
  const pendingWritesRef = useRef<Map<string, PendingNoteWrite>>(new Map())
  const flushTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map())

  const { saveMeeting } = useLeadershipMeetings()
  const view = useLeadershipMeetingWeek(meetingId, week)
  const viewRef = useRef(view)
  viewRef.current = view
  const sw = useStandardWork()
  const groups = useGroups()
  const portfolio = usePortfolio()

  const flushNote = useCallback((topicId: string) => {
    const timer = flushTimersRef.current.get(topicId)
    if (timer !== undefined) {
      clearTimeout(timer)
      flushTimersRef.current.delete(topicId)
    }
    const pending = pendingWritesRef.current.get(topicId)
    if (!pending) return
    pendingWritesRef.current.delete(topicId)
    if (pending.standing) void viewRef.current.updateStanding(pending.topicId, pending.patch)
    else void viewRef.current.updateTopic(pending.topicId, pending.patch)
  }, [])

  const flushAllNotes = useCallback(() => {
    for (const topicId of [...pendingWritesRef.current.keys()]) flushNote(topicId)
  }, [flushNote])

  // Flush unsaved drafts on unmount.
  useEffect(() => () => flushAllNotes(), [flushAllNotes])

  // Reset local UI state when switching between meetings.
  useEffect(() => {
    flushAllNotes()
    setNoteDrafts({})
    setOpenTopicId(null)
    setPeekLastWeekId(null)
    setAddingTopicChId(null)
    setNewTopicTitle('')
    setNewTopicKind('discuss')
    setEditingMeta(false)
    setExporting(false)
    setCaptureChapterId('')
    setCaptureInput('')
    setStandingDrafts({})
    setStandingLiveDrafts({})
    setNewChapterTitle('')
    setNewChapterMinutes('15')
  }, [meetingId, flushAllNotes])

  // Clear local note drafts when changing week (after flushing the previous week's pending edits).
  useEffect(() => {
    flushAllNotes()
    setNoteDrafts({})
  }, [week, flushAllNotes])

  const resolved = view.resolved
  const meeting = view.meeting
  const weekLabel = useMemo(() => `W${isoWeekNumber(view.monday)}`, [view.monday])
  const linkedGroup = useMemo(
    () => (meeting?.value.group_label ? groups.groups.find((g) => g.label === meeting.value.group_label) ?? null : null),
    [groups.groups, meeting?.value.group_label],
  )

  const activeCaptureChapterId = useMemo(() => {
    if (!resolved) return ''
    if (resolved.chapters.some((c) => c.id === captureChapterId)) return captureChapterId
    return resolved.chapters[0]?.id ?? ''
  }, [resolved, captureChapterId])

  if (!view.on) return <ProOffNotice title={t('pro.leadershipMeetings.nav.heading')} />

  if (!meeting || !resolved) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-2 px-6 text-center">
        <h1 className="text-card-title text-text">{t('pro.leadershipMeetings.notFound')}</h1>
        <button
          type="button"
          onClick={() => void navigate({ to: '/standard-work' })}
          className="text-meta text-accent-blue hover:underline"
        >
          {t('pro.leadershipMeetings.backToStandardWork')}
        </button>
      </div>
    )
  }

  const totalMinutes = resolved.chapters.reduce((sum, ch) => sum + (ch.minutes ?? 0), 0)
  const capturedTotal = resolved.decisions.length + resolved.actions.length

  const liveSummary = (live: ResolvedTopic['live']): string | null => {
    if (live === 'deviations') {
      const n = sw.recentDeviations.length
      return n > 0
        ? t('pro.leadershipMeetings.live.deviationsCount', { count: n })
        : t('pro.leadershipMeetings.live.deviationsNone')
    }
    if (live === 'initiatives') {
      return t('pro.leadershipMeetings.live.initiativesCount', { count: portfolio.ranked.length })
    }
    if (live === 'overdue_actions') {
      return linkedGroup
        ? t('pro.leadershipMeetings.live.linkedGroup', { group: linkedGroup.name })
        : t('pro.leadershipMeetings.live.overdueHint')
    }
    return null
  }

  /** What a standing topic follows, in words: the name its choice has in the list below. */
  const liveName = (live: ResolvedTopic['live']): string | null => {
    if (live === 'deviations') return t('pro.leadershipMeetings.template.liveDeviations')
    if (live === 'overdue_actions') return t('pro.leadershipMeetings.template.liveOverdue')
    if (live === 'initiatives') return t('pro.leadershipMeetings.template.liveInitiatives')
    return null
  }

  const kindLabel = (kind: MeetingTopicKind | null): string => {
    if (kind === 'decision') return t('pro.leadershipMeetings.kind.decision')
    if (kind === 'escalate') return t('pro.leadershipMeetings.kind.escalate')
    if (kind === 'fyi') return t('pro.leadershipMeetings.kind.fyi')
    return t('pro.leadershipMeetings.kind.discuss')
  }

  const kindTone = (kind: MeetingTopicKind | null): string => {
    if (kind === 'decision') return 'text-status-today'
    if (kind === 'escalate') return 'text-status-overdue'
    return 'text-text-secondary'
  }

  const toggleTopicReady = (topic: ResolvedTopic) => {
    if (topic.standing) void view.updateStanding(topic.id, { ready: !topic.ready })
    else void view.updateTopic(topic.id, { ready: !topic.ready })
  }

  const toggleTopicDiscussed = (topic: ResolvedTopic) => {
    if (topic.standing) void view.updateStanding(topic.id, { discussed: !topic.discussed })
    else void view.updateTopic(topic.id, { discussed: !topic.discussed })
  }

  const scheduleNoteSave = (topic: ResolvedTopic, patch: { notes?: string; private_note?: string }) => {
    const prev = pendingWritesRef.current.get(topic.id)
    pendingWritesRef.current.set(topic.id, {
      standing: topic.standing,
      topicId: topic.id,
      patch: { ...(prev?.patch ?? {}), ...patch },
    })
    const existing = flushTimersRef.current.get(topic.id)
    if (existing !== undefined) clearTimeout(existing)
    flushTimersRef.current.set(
      topic.id,
      setTimeout(() => flushNote(topic.id), 350),
    )
  }

  const updateTopicNotes = (topic: ResolvedTopic, notes: string) => {
    setNoteDrafts((prev) => ({ ...prev, [topic.id]: { ...prev[topic.id], notes } }))
    scheduleNoteSave(topic, { notes })
  }

  const updateTopicPrivate = (topic: ResolvedTopic, privateNote: string) => {
    setNoteDrafts((prev) => ({ ...prev, [topic.id]: { ...prev[topic.id], privateNote } }))
    scheduleNoteSave(topic, { private_note: privateNote })
  }

  const submitNewTopic = async (chapterId: string) => {
    const id = await view.addTopic(chapterId, newTopicTitle, newTopicKind)
    if (id) {
      setNewTopicTitle('')
      setAddingTopicChId(null)
      setOpenTopicId(id)
    }
  }

  const submitCapture = async () => {
    const raw = captureInput.trim()
    if (!raw || !activeCaptureChapterId || capturing) return
    setCapturing(true)
    let ok = false
    try {
      if (captureKind === 'action') {
        const res = await view.captureAction(activeCaptureChapterId, raw)
        ok = res !== false
        if (res === 'saved') toast.success(t('pro.leadershipMeetings.capture.actionSaved'))
        else if (res === 'no-inbox') toast.info(t('pro.leadershipMeetings.capture.actionSavedNoInbox'))
      } else if (captureKind === 'decision') {
        ok = await view.captureDecision(activeCaptureChapterId, raw)
        if (ok) toast.success(t('pro.leadershipMeetings.capture.decisionSaved'))
      } else {
        const id = await view.addTopic(activeCaptureChapterId, raw, 'discuss')
        ok = !!id
        if (ok) toast.success(t('pro.leadershipMeetings.capture.topicSaved'))
      }
    } catch {
      toast.error(t('pro.leadershipMeetings.capture.failed'))
    } finally {
      setCapturing(false)
    }
    if (ok) {
      setCaptureInput('')
      captureInputRef.current?.focus()
    }
  }

  const focusCapture = (kind: CaptureKind, chapterId: string) => {
    setCaptureKind(kind)
    setCaptureChapterId(chapterId)
    setTimeout(() => captureInputRef.current?.focus(), 0)
  }

  // Template mutations
  const moveChapter = (index: number, delta: number) => {
    const chapters = [...meeting.value.chapters]
    const target = index + delta
    if (target < 0 || target >= chapters.length) return
    ;[chapters[index], chapters[target]] = [chapters[target], chapters[index]]
    void saveMeeting(meeting.id, { ...meeting.value, chapters })
  }

  const removeChapter = (chapterId: string) => {
    const chapters = meeting.value.chapters.filter((c) => c.id !== chapterId)
    void saveMeeting(meeting.id, { ...meeting.value, chapters })
  }

  const addStandingTopic = (chapterId: string) => {
    const title = (standingDrafts[chapterId] ?? '').trim()
    if (!title) return
    const live = (standingLiveDrafts[chapterId] || null) as LeadershipLiveKind | null
    const chapters = meeting.value.chapters.map((c) =>
      c.id === chapterId
        ? { ...c, standing: [...c.standing, { id: newLedgerId(), title, live }] }
        : c,
    )
    void saveMeeting(meeting.id, { ...meeting.value, chapters })
    setStandingDrafts((prev) => ({ ...prev, [chapterId]: '' }))
    setStandingLiveDrafts((prev) => ({ ...prev, [chapterId]: '' }))
  }

  const removeStandingTopic = (chapterId: string, standingId: string) => {
    const chapters = meeting.value.chapters.map((c) =>
      c.id === chapterId ? { ...c, standing: c.standing.filter((s) => s.id !== standingId) } : c,
    )
    void saveMeeting(meeting.id, { ...meeting.value, chapters })
  }

  const addChapter = () => {
    const title = newChapterTitle.trim()
    if (!title) return
    const mins = Number(newChapterMinutes)
    const chapters = [
      ...meeting.value.chapters,
      {
        id: newLedgerId(),
        title,
        minutes: Number.isFinite(mins) && mins > 0 ? Math.round(mins) : null,
        standing: [],
      },
    ]
    void saveMeeting(meeting.id, { ...meeting.value, chapters })
    setNewChapterTitle('')
  }

  const capturePlaceholder =
    captureKind === 'action'
      ? t('pro.leadershipMeetings.capture.actionPlaceholder')
      : captureKind === 'decision'
        ? t('pro.leadershipMeetings.capture.decisionPlaceholder')
        : t('pro.leadershipMeetings.capture.topicPlaceholder')

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <ReadingScroll>
        <div className="mx-auto w-full max-w-[740px] space-y-6 px-6 py-7" data-pro-leadership-meeting={meeting.id}>
          {/* Calm Header */}
          <header className="space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h1 className="text-page-title text-text">{meeting.value.name}</h1>
                <div className="mt-0.5 flex flex-wrap items-center gap-2 text-meta text-text-secondary">
                  {meeting.value.schedule && <span>{meeting.value.schedule}</span>}
                  {totalMinutes > 0 && <span>· {totalMinutes}m</span>}
                  <span>
                    · {t('pro.leadershipMeetings.preppedCount', {
                      ready: resolved.readiness.ready,
                      total: resolved.readiness.total,
                    })}
                  </span>
                  {linkedGroup && <span>· {linkedGroup.name}</span>}
                </div>
              </div>

              <div className="flex items-center gap-2">
                <div className="flex items-center text-meta text-text-secondary">
                  <button
                    type="button"
                    aria-label={t('pro.leadershipMeetings.prevWeek')}
                    onClick={() => setWeek((w) => shiftWeek(w, -1))}
                    className="rounded-control p-1 hover:bg-bg-hover hover:text-text"
                  >
                    <ChevronLeft className="h-4 w-4" aria-hidden />
                  </button>
                  <span className="px-1.5 font-medium tabular-nums text-text">{weekLabel}</span>
                  <button
                    type="button"
                    aria-label={t('pro.leadershipMeetings.nextWeek')}
                    onClick={() => setWeek((w) => shiftWeek(w, 1))}
                    className="rounded-control p-1 hover:bg-bg-hover hover:text-text"
                  >
                    <ChevronRight className="h-4 w-4" aria-hidden />
                  </button>
                </div>
                <button
                  type="button"
                  aria-label={t('pro.leadershipMeetings.editMeeting')}
                  onClick={() => setEditingMeta(true)}
                  className="rounded-control p-1.5 text-text-secondary hover:bg-bg-hover hover:text-text"
                >
                  <Pencil className="h-3.5 w-3.5" aria-hidden />
                </button>
                <Button variant="secondary" onClick={() => setExporting(true)}>
                  <Download className="mr-1.5 h-3.5 w-3.5" aria-hidden />
                  {t('pro.leadershipMeetings.exportButton')}
                </Button>
              </div>
            </div>

            {/* Clean Underline Mode Tabs */}
            <div className="flex items-center gap-6 border-b border-border text-meta" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'prep'}
                onClick={() => setTab('prep')}
                className={cn(
                  '-mb-px border-b-2 pb-2.5 transition-colors duration-fade-fast',
                  tab === 'prep' ? 'border-accent-blue font-semibold text-text' : 'border-transparent text-text-secondary hover:text-text',
                )}
              >
                {t('pro.leadershipMeetings.tabs.prepare')}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'run'}
                onClick={() => setTab('run')}
                className={cn(
                  '-mb-px border-b-2 pb-2.5 transition-colors duration-fade-fast',
                  tab === 'run' ? 'border-accent-blue font-semibold text-text' : 'border-transparent text-text-secondary hover:text-text',
                )}
              >
                {t('pro.leadershipMeetings.tabs.run')}
                {capturedTotal > 0 && <span className="ml-1.5 text-caption tabular-nums text-text-secondary">{capturedTotal}</span>}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'template'}
                onClick={() => setTab('template')}
                className={cn(
                  '-mb-px border-b-2 pb-2.5 transition-colors duration-fade-fast',
                  tab === 'template' ? 'border-accent-blue font-semibold text-text' : 'border-transparent text-text-secondary hover:text-text',
                )}
              >
                {t('pro.leadershipMeetings.tabs.template')}
              </button>
            </div>
          </header>

          {/* TAB 1: PREPARE */}
          {tab === 'prep' && (
            <div className="space-y-7">
              {resolved.chapters.map((chapter, idx) => (
                <section key={chapter.id} className="space-y-1">
                  <div className="flex items-baseline justify-between border-b border-border pb-1.5">
                    <h2 className="text-caption font-semibold uppercase tracking-wider text-text-secondary">
                      {idx + 1}. {chapter.title}
                    </h2>
                    {chapter.minutes && (
                      <span className="text-caption tabular-nums text-text-secondary">{chapter.minutes}m</span>
                    )}
                  </div>

                  <div className="divide-y divide-border">
                    {chapter.topics.map((topic) => {
                      const open = openTopicId === topic.id
                      const live = liveSummary(topic.live)
                      const draftNotes = noteDrafts[topic.id]?.notes ?? topic.notes
                      const draftPrivate = noteDrafts[topic.id]?.privateNote ?? topic.privateNote
                      if (!open) {
                        return (
                          <div
                            key={topic.id}
                            className="flex items-start gap-3 rounded-control px-2 py-2.5 transition-colors duration-fade-fast hover:bg-bg-hover"
                          >
                            <button
                              type="button"
                              aria-label={topic.ready ? t('pro.leadershipMeetings.markDraft') : t('pro.leadershipMeetings.markPrepped')}
                              onClick={() => toggleTopicReady(topic)}
                              className={cn(
                                'mt-1 h-3.5 w-3.5 shrink-0 rounded-full border transition-colors duration-fade-fast',
                                topic.ready
                                  ? 'border-status-done bg-status-done'
                                  : 'border-control-ring hover:border-accent-blue',
                              )}
                            />
                            <button
                              type="button"
                              onClick={() => setOpenTopicId(topic.id)}
                              className="min-w-0 flex-1 text-left focus:outline-none focus-visible:underline"
                            >
                              <div className="flex items-baseline justify-between gap-3">
                                <span className="truncate text-task-title text-text">{topic.title}</span>
                                {!topic.standing && topic.kind && (
                                  <span className={cn('shrink-0 text-caption', kindTone(topic.kind))}>
                                    {kindLabel(topic.kind)}
                                  </span>
                                )}
                              </div>
                              {draftNotes.trim() ? (
                                <p className="mt-0.5 truncate text-meta text-text-secondary">{draftNotes}</p>
                              ) : (
                                <p className="mt-0.5 italic text-meta text-text-secondary">
                                  {t('pro.leadershipMeetings.addTalkingPoints')}
                                </p>
                              )}
                              {live && <p className="mt-0.5 text-caption text-accent-blue">{live}</p>}
                            </button>
                          </div>
                        )
                      }

                      return (
                        <div key={topic.id} className="my-2 space-y-3 rounded-card border border-border bg-bg-card p-4">
                          <div className="flex items-start gap-3">
                            <button
                              type="button"
                              aria-label={topic.ready ? t('pro.leadershipMeetings.markDraft') : t('pro.leadershipMeetings.markPrepped')}
                              onClick={() => toggleTopicReady(topic)}
                              className={cn(
                                'mt-1 h-3.5 w-3.5 shrink-0 rounded-full border transition-colors duration-fade-fast',
                                topic.ready ? 'border-status-done bg-status-done' : 'border-control-ring',
                              )}
                            />
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-card-title text-text">{topic.title}</span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    flushNote(topic.id)
                                    setOpenTopicId(null)
                                  }}
                                  className="text-meta text-text-secondary hover:text-text"
                                >
                                  {t('pro.standardWork.done')}
                                </button>
                              </div>
                              <div className="mt-0.5 text-caption text-text-secondary">
                                {topic.standing
                                  ? t('pro.leadershipMeetings.standingLabel')
                                  : kindLabel(topic.kind)}
                                {live ? ` · ${live}` : ''}
                              </div>
                            </div>
                          </div>

                          <div className="space-y-2.5 pl-6">
                            <textarea
                              rows={3}
                              value={draftNotes}
                              onChange={(e) => updateTopicNotes(topic, e.target.value)}
                              onBlur={() => flushNote(topic.id)}
                              placeholder={t('pro.leadershipMeetings.notesPlaceholder', { week: weekLabel })}
                              className={cn(INPUT, 'w-full resize-y')}
                            />
                            <input
                              value={draftPrivate}
                              onChange={(e) => updateTopicPrivate(topic, e.target.value)}
                              onBlur={() => flushNote(topic.id)}
                              placeholder={t('pro.leadershipMeetings.privateNotePlaceholder')}
                              className={cn(INPUT, 'w-full')}
                            />
                            {peekLastWeekId === topic.id && topic.lastWeekNotes && (
                              <div className="border-l-2 border-border pl-3 text-meta text-text-secondary">
                                <span className="font-medium text-text">{t('pro.leadershipMeetings.lastWeek')}:</span>{' '}
                                {topic.lastWeekNotes}
                              </div>
                            )}

                            <div className="flex flex-wrap items-center gap-4 pt-1 text-meta text-text-secondary">
                              <button
                                type="button"
                                onClick={() => toggleTopicReady(topic)}
                                className={cn('font-medium', topic.ready ? 'text-status-done' : 'text-text')}
                              >
                                {topic.ready
                                  ? t('pro.leadershipMeetings.preppedCheck')
                                  : t('pro.leadershipMeetings.markPrepped')}
                              </button>
                              {topic.lastWeekNotes && (
                                <button
                                  type="button"
                                  onClick={() => setPeekLastWeekId(peekLastWeekId === topic.id ? null : topic.id)}
                                  className="hover:text-text"
                                >
                                  {t('pro.leadershipMeetings.lastWeek')}
                                </button>
                              )}
                              {!topic.standing && (
                                <>
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      const ok = await view.promoteToStanding(topic.id)
                                      if (ok) {
                                        setOpenTopicId(null)
                                        toast.success(t('pro.leadershipMeetings.promotedStanding'))
                                      }
                                    }}
                                    className="hover:text-text"
                                  >
                                    {t('pro.leadershipMeetings.makeStanding')}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      const ok = await view.carryTopicToNextWeek(topic.id)
                                      if (ok) toast.success(t('pro.leadershipMeetings.carriedNextWeek'))
                                    }}
                                    className="hover:text-text"
                                  >
                                    {t('pro.leadershipMeetings.carryNextWeek')}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      void view.removeTopic(topic.id)
                                      setOpenTopicId(null)
                                    }}
                                    className="text-danger hover:underline"
                                  >
                                    {t('common.remove')}
                                  </button>
                                </>
                              )}
                            </div>
                          </div>
                        </div>
                      )
                    })}
                  </div>

                  {/* Ghost Add Topic Composer */}
                  {addingTopicChId === chapter.id ? (
                    <div className="flex flex-wrap items-center gap-2 pt-2">
                      <input
                        value={newTopicTitle}
                        onChange={(e) => setNewTopicTitle(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault()
                            void submitNewTopic(chapter.id)
                          }
                          if (e.key === 'Escape') setAddingTopicChId(null)
                        }}
                        placeholder={t('pro.leadershipMeetings.newTopicPlaceholder')}
                        autoFocus
                        className={cn(INPUT, 'min-w-[180px] flex-1')}
                      />
                      <select
                        value={newTopicKind}
                        onChange={(e) => setNewTopicKind(e.target.value as MeetingTopicKind)}
                        className={INPUT}
                      >
                        <option value="discuss">{t('pro.leadershipMeetings.kind.discuss')}</option>
                        <option value="decision">{t('pro.leadershipMeetings.kind.decision')}</option>
                        <option value="escalate">{t('pro.leadershipMeetings.kind.escalate')}</option>
                        <option value="fyi">{t('pro.leadershipMeetings.kind.fyi')}</option>
                      </select>
                      <Button variant="primary" onClick={() => void submitNewTopic(chapter.id)} disabled={!newTopicTitle.trim()}>
                        {t('common.add')}
                      </Button>
                      <button
                        type="button"
                        onClick={() => setAddingTopicChId(null)}
                        className="px-2 py-1 text-meta text-text-secondary hover:text-text"
                      >
                        {t('common.cancel')}
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setAddingTopicChId(chapter.id)
                        setNewTopicTitle('')
                        setNewTopicKind('discuss')
                      }}
                      className="w-full rounded-control px-2 py-1.5 text-left text-meta text-text-secondary transition-colors duration-fade-fast hover:text-text"
                    >
                      + {t('pro.leadershipMeetings.addTopic')}
                    </button>
                  )}
                </section>
              ))}
            </div>
          )}

          {/* TAB 2: RUN & CAPTURE */}
          {tab === 'run' && (
            <div className="space-y-7 pb-6">
              {resolved.chapters.map((chapter, idx) => {
                const isTarget = activeCaptureChapterId === chapter.id
                return (
                  <section key={chapter.id} className="space-y-1.5">
                    <div className="flex items-baseline justify-between border-b border-border pb-1.5">
                      <button
                        type="button"
                        onClick={() => setCaptureChapterId(chapter.id)}
                        className={cn(
                          'text-caption font-semibold uppercase tracking-wider transition-colors duration-fade-fast',
                          isTarget ? 'text-accent-blue' : 'text-text-secondary hover:text-text',
                        )}
                      >
                        {idx + 1}. {chapter.title}
                        {isTarget ? ` · ${t('pro.leadershipMeetings.capture.capturingHere')}` : ''}
                      </button>
                      {chapter.minutes && (
                        <span className="text-caption tabular-nums text-text-secondary">{chapter.minutes}m</span>
                      )}
                    </div>

                    <div className="space-y-1">
                      {chapter.topics.map((topic) => (
                        <div
                          key={topic.id}
                          className="group flex items-start gap-3 rounded-control px-2 py-2 transition-colors duration-fade-fast hover:bg-bg-hover"
                        >
                          <div className="pt-0.5">
                            <Checkbox
                              checked={topic.discussed}
                              onChange={() => toggleTopicDiscussed(topic)}
                              aria-label={topic.title}
                            />
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className={cn('text-task-title text-text', topic.discussed && 'line-through text-text-secondary')}>
                              {topic.title}
                            </div>
                            {topic.notes.trim() && (
                              <div className="mt-0.5 text-meta text-text-secondary">{topic.notes}</div>
                            )}
                          </div>
                          <div className="flex shrink-0 items-center gap-2 text-caption opacity-0 transition-opacity duration-fade-fast group-hover:opacity-100 focus-within:opacity-100">
                            <button
                              type="button"
                              onClick={() => focusCapture('action', chapter.id)}
                              className="text-accent-blue hover:underline"
                            >
                              + {t('pro.leadershipMeetings.capture.action')}
                            </button>
                            <button
                              type="button"
                              onClick={() => focusCapture('decision', chapter.id)}
                              className="text-status-today hover:underline"
                            >
                              + {t('pro.leadershipMeetings.capture.decision')}
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>

                    {/* Captured Decisions & Actions tucked quietly under the chapter */}
                    {(chapter.decisions.length > 0 || chapter.actions.length > 0) && (
                      <div className="ml-7 space-y-1.5 pt-1 text-meta">
                        {chapter.decisions.map((decision) => (
                          <div
                            key={decision.id}
                            className="group flex items-baseline justify-between gap-2 border-l-2 border-status-today py-0.5 pl-3"
                          >
                            <span className="text-text">
                              <span className="font-medium text-status-today">{t('pro.leadershipMeetings.capture.decision')}</span>{' '}
                              · {decision.text}
                            </span>
                            <button
                              type="button"
                              aria-label={t('common.remove')}
                              onClick={() => void view.removeDecision(decision.id)}
                              className="text-caption text-text-secondary opacity-0 hover:text-danger focus:opacity-100 group-hover:opacity-100"
                            >
                              {t('common.remove')}
                            </button>
                          </div>
                        ))}
                        {chapter.actions.map((action) => (
                          <div
                            key={action.id}
                            className="group flex items-baseline justify-between gap-2 border-l-2 border-accent-blue py-0.5 pl-3"
                          >
                            <span className="text-text">
                              {action.owner && <span className="font-medium text-accent-blue">{action.owner} </span>}
                              {action.title}
                            </span>
                            <div className="flex shrink-0 items-center gap-2 text-caption text-text-secondary">
                              {action.due && <span className="tabular-nums">{action.due}</span>}
                              <button
                                type="button"
                                aria-label={t('common.remove')}
                                onClick={() => void view.removeAction(action.id)}
                                className="opacity-0 hover:text-danger focus:opacity-100 group-hover:opacity-100"
                              >
                                {t('common.remove')}
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </section>
                )
              })}
            </div>
          )}

          {/* TAB 3: TEMPLATE */}
          {tab === 'template' && (
            <div className="space-y-6">
              <p className="text-meta text-text-secondary">{t('pro.leadershipMeetings.template.note')}</p>

              {meeting.value.chapters.map((chapter, idx) => (
                <section key={chapter.id} className="space-y-2">
                  <div className="flex items-center justify-between border-b border-border pb-1.5">
                    <span className="text-caption font-semibold uppercase tracking-wider text-text-secondary">
                      {idx + 1}. {chapter.title}
                      {chapter.minutes ? ` · ${chapter.minutes}m` : ''}
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={idx === 0}
                        aria-label={t('pro.leadershipMeetings.template.moveUp')}
                        onClick={() => moveChapter(idx, -1)}
                        className="rounded-control p-1 text-text-secondary hover:bg-bg-hover hover:text-text disabled:opacity-30"
                      >
                        <ArrowUp className="h-3.5 w-3.5" aria-hidden />
                      </button>
                      <button
                        type="button"
                        disabled={idx === meeting.value.chapters.length - 1}
                        aria-label={t('pro.leadershipMeetings.template.moveDown')}
                        onClick={() => moveChapter(idx, 1)}
                        className="rounded-control p-1 text-text-secondary hover:bg-bg-hover hover:text-text disabled:opacity-30"
                      >
                        <ArrowDown className="h-3.5 w-3.5" aria-hidden />
                      </button>
                      <button
                        type="button"
                        aria-label={t('pro.leadershipMeetings.template.removeChapter')}
                        onClick={() => removeChapter(chapter.id)}
                        className="rounded-control p-1 text-text-secondary hover:bg-bg-hover hover:text-danger"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden />
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1">
                    {chapter.standing.map((item) => (
                      <div key={item.id} className="flex items-center justify-between gap-2 rounded-control px-2 py-1.5 text-meta hover:bg-bg-hover">
                        <span className="text-text">
                          {item.title}
                          {liveName(item.live ?? null) && (
                            <span className="ml-1.5 text-caption text-accent-blue">· {liveName(item.live ?? null)}</span>
                          )}
                        </span>
                        <button
                          type="button"
                          onClick={() => removeStandingTopic(chapter.id, item.id)}
                          className="text-caption text-text-secondary hover:text-danger"
                        >
                          {t('common.remove')}
                        </button>
                      </div>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-0.5">
                    <input
                      value={standingDrafts[chapter.id] ?? ''}
                      onChange={(e) => setStandingDrafts((prev) => ({ ...prev, [chapter.id]: e.target.value }))}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault()
                          addStandingTopic(chapter.id)
                        }
                      }}
                      placeholder={t('pro.leadershipMeetings.template.addStandingPlaceholder')}
                      className={cn(INPUT, 'min-w-[180px] flex-1')}
                    />
                    <select
                      value={standingLiveDrafts[chapter.id] ?? ''}
                      onChange={(e) => setStandingLiveDrafts((prev) => ({ ...prev, [chapter.id]: e.target.value }))}
                      className={INPUT}
                    >
                      <option value="">{t('pro.leadershipMeetings.template.liveNone')}</option>
                      <option value="deviations">{t('pro.leadershipMeetings.template.liveDeviations')}</option>
                      <option value="overdue_actions">{t('pro.leadershipMeetings.template.liveOverdue')}</option>
                      <option value="initiatives">{t('pro.leadershipMeetings.template.liveInitiatives')}</option>
                    </select>
                    <Button
                      variant="secondary"
                      onClick={() => addStandingTopic(chapter.id)}
                      disabled={!(standingDrafts[chapter.id] ?? '').trim()}
                    >
                      {t('common.add')}
                    </Button>
                  </div>
                </section>
              ))}

              {/* Add Chapter */}
              <div className="flex flex-wrap items-center gap-2 border-t border-border pt-4">
                <input
                  value={newChapterTitle}
                  onChange={(e) => setNewChapterTitle(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      addChapter()
                    }
                  }}
                  placeholder={t('pro.leadershipMeetings.template.newChapterPlaceholder')}
                  className={cn(INPUT, 'min-w-[200px] flex-1')}
                />
                <input
                  type="number"
                  min={5}
                  max={120}
                  value={newChapterMinutes}
                  onChange={(e) => setNewChapterMinutes(e.target.value)}
                  aria-label={t('pro.leadershipMeetings.template.minutes')}
                  className={cn(INPUT, 'w-16 tabular-nums')}
                />
                <Button variant="secondary" onClick={addChapter} disabled={!newChapterTitle.trim()}>
                  <Plus className="mr-1 h-3.5 w-3.5" aria-hidden />
                  {t('pro.leadershipMeetings.template.addChapter')}
                </Button>
              </div>
            </div>
          )}
        </div>
      </ReadingScroll>

      {/* Grounded Sticky Live Capture Bar (only in Run & Capture mode) */}
      {tab === 'run' && resolved.chapters.length > 0 && (
        <div className="shrink-0 border-t border-border bg-bg-card px-6 py-3">
          <div className="mx-auto max-w-[740px] space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-meta">
              <div className="flex items-center gap-4">
                <button
                  type="button"
                  onClick={() => {
                    setCaptureKind('action')
                    captureInputRef.current?.focus()
                  }}
                  className={cn(
                    captureKind === 'action' ? 'font-semibold text-accent-blue' : 'text-text-secondary hover:text-text',
                  )}
                >
                  {t('pro.leadershipMeetings.capture.action')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCaptureKind('decision')
                    captureInputRef.current?.focus()
                  }}
                  className={cn(
                    captureKind === 'decision' ? 'font-semibold text-status-today' : 'text-text-secondary hover:text-text',
                  )}
                >
                  {t('pro.leadershipMeetings.capture.decision')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCaptureKind('topic')
                    captureInputRef.current?.focus()
                  }}
                  className={cn(
                    captureKind === 'topic' ? 'font-semibold text-text' : 'text-text-secondary hover:text-text',
                  )}
                >
                  {t('pro.leadershipMeetings.capture.topic')}
                </button>
              </div>
              <select
                value={activeCaptureChapterId}
                onChange={(e) => setCaptureChapterId(e.target.value)}
                aria-label={t('pro.leadershipMeetings.capture.chapter')}
                className="bg-transparent text-caption text-text-secondary focus:outline-none"
              >
                {resolved.chapters.map((ch, idx) => (
                  <option key={ch.id} value={ch.id}>
                    {idx + 1}. {ch.title}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex items-center gap-2">
              <input
                ref={captureInputRef}
                value={captureInput}
                onChange={(e) => setCaptureInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    void submitCapture()
                  }
                }}
                placeholder={capturePlaceholder}
                className={cn(INPUT, 'flex-1')}
              />
              <Button variant="primary" onClick={() => void submitCapture()} disabled={capturing || !captureInput.trim()}>
                {t('common.add')}
              </Button>
            </div>
          </div>
        </div>
      )}

      {editingMeta && (
        <LeadershipMeetingDialog
          meeting={meeting}
          onClose={() => setEditingMeta(false)}
          onDeleted={() => void navigate({ to: '/standard-work' })}
        />
      )}

      {exporting && (
        <MeetingExportDialog
          resolved={resolved}
          weekLabel={weekLabel}
          defaultKind={tab === 'run' ? 'minutes' : 'agenda'}
          onClose={() => setExporting(false)}
        />
      )}
    </div>
  )
}
