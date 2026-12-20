import { useCallback, useMemo } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useDayKey } from '@/stores/day-store'
import { t } from '../../shared/i18n'
import { dateOnlyDue, toLocalDate, type LocalDate } from '../../shared/due-dates'
import {
  recordValue,
  type LeadershipMeetingValue,
  type LogValue,
  type MeetingPrepTopic,
  type MeetingStandingState,
  type MeetingTopicKind,
} from '../../shared/pro/ledger'
import {
  emptyPrep,
  leadershipMeetingsOf,
  meetingReadiness,
  prepKeyOf,
  prepOf,
  promoteTopicToStanding,
  resolveMeetingWeek,
  shiftWeek,
  withActionAdded,
  withActionRemoved,
  withDecisionAdded,
  withDecisionRemoved,
  withStandingState,
  withTopicAdded,
  withTopicRemoved,
  withTopicUpdated,
} from '../../shared/pro/leadership-meetings'
import { weekStartMonday } from '../../shared/pro/standard-work'
import { parse, getParserConfig } from '@/lib/task-parser'
import { buildCreateExtras } from '@/lib/composer-queue'
import { finishProCapture, groupLabelOf, proPersonLabelId, withProFields } from '@/lib/pro/capture'
import { isTempTaskId } from '@/lib/pending-cache'
import { withDefaultReminder } from '../../shared/default-reminder'
import type { CreateTaskPayload, Label } from '@/lib/vikunja-types'
import { currentLedger, newLedgerId, setRecord, useProLedger, writeLedger } from './use-pro-ledger'
import { usePro } from './use-pro'
import { useAppConfig } from './use-app-config'
import { useLabels } from './use-labels'
import { usePeople } from './use-people'
import { useGroups } from './use-groups'
import { useWorkMode } from './use-work-mode'
import { useAddLabel, useCreateLabel, useCreateTask } from './use-task-mutations'
import { useProPrefs } from './use-pro-prefs'

export function useLeadershipMeetings() {
  const pro = usePro()
  const { ledger } = useProLedger()
  const queryClient = useQueryClient()
  const dayKey = useDayKey()
  const today: LocalDate = useMemo(() => toLocalDate(new Date()), [dayKey])
  const currentWeek = useMemo(() => weekStartMonday(today), [today])

  const meetings = useMemo(() => (pro.on ? leadershipMeetingsOf(ledger) : []), [pro.on, ledger])

  const readinessOf = useCallback(
    (meetingId: string, week: LocalDate = currentWeek) => {
      const meeting = recordValue(ledger.leadership_meetings, meetingId)
      if (!meeting) return { ready: 0, total: 0 }
      return meetingReadiness(meeting, prepOf(ledger, meetingId, week))
    },
    [ledger, currentWeek],
  )

  const saveMeeting = useCallback(
    async (id: string | null, value: LeadershipMeetingValue): Promise<string | null> => {
      const targetId = id || newLedgerId()
      const ok = await writeLedger(queryClient, [setRecord('leadership_meetings', targetId, value)])
      return ok ? targetId : null
    },
    [queryClient],
  )

  const deleteMeeting = useCallback(
    async (id: string): Promise<boolean> => writeLedger(queryClient, [setRecord('leadership_meetings', id, null)]),
    [queryClient],
  )

  return {
    on: pro.on,
    meetings,
    today,
    currentWeek,
    readinessOf,
    saveMeeting,
    deleteMeeting,
  }
}

export function useLeadershipMeetingWeek(meetingId: string, week: LocalDate) {
  const pro = usePro()
  const { ledger } = useProLedger()
  const queryClient = useQueryClient()
  const { data: config } = useAppConfig()
  const { data: labels = [] } = useLabels()
  const people = usePeople()
  const groups = useGroups()
  const workMode = useWorkMode()
  const prefs = useProPrefs()
  const createTask = useCreateTask()
  const createLabel = useCreateLabel({ silent: true })
  const addLabel = useAddLabel({ silent: true })

  const monday = useMemo(() => weekStartMonday(week), [week])
  const prevMonday = useMemo(() => shiftWeek(monday, -1), [monday])
  const nextMonday = useMemo(() => shiftWeek(monday, 1), [monday])
  const meeting = useMemo(() => {
    const value = recordValue(ledger.leadership_meetings, meetingId)
    return value ? { id: meetingId, value } : null
  }, [ledger.leadership_meetings, meetingId])

  const resolved = useMemo(() => {
    if (!meeting) return null
    return resolveMeetingWeek(
      meeting,
      monday,
      prepOf(ledger, meetingId, monday),
      prepOf(ledger, meetingId, prevMonday),
    )
  }, [meeting, monday, prevMonday, ledger, meetingId])

  const mutatePrep = useCallback(
    async (
      targetWeek: LocalDate,
      transform: (prep: ReturnType<typeof emptyPrep>) => ReturnType<typeof emptyPrep>,
    ): Promise<boolean> => {
      const key = prepKeyOf(meetingId, targetWeek)
      const current = recordValue(currentLedger(queryClient).meeting_preps, key) ?? emptyPrep(meetingId, targetWeek)
      return writeLedger(queryClient, [setRecord('meeting_preps', key, transform(current))])
    },
    [queryClient, meetingId],
  )

  const updateStanding = useCallback(
    (standingId: string, patch: Partial<MeetingStandingState>) =>
      mutatePrep(monday, (prep) => withStandingState(prep, standingId, patch)),
    [mutatePrep, monday],
  )

  const addTopic = useCallback(
    (chapterId: string, title: string, kind: MeetingTopicKind = 'discuss'): Promise<string | null> => {
      const trimmed = title.trim()
      if (!trimmed) return Promise.resolve(null)
      const id = newLedgerId()
      return mutatePrep(monday, (prep) =>
        withTopicAdded(prep, { id, chapter_id: chapterId, title: trimmed, kind, notes: '', private_note: '', ready: false, discussed: false }),
      ).then((ok) => (ok ? id : null))
    },
    [mutatePrep, monday],
  )

  const updateTopic = useCallback(
    (topicId: string, patch: Partial<MeetingPrepTopic>) =>
      mutatePrep(monday, (prep) => withTopicUpdated(prep, topicId, patch)),
    [mutatePrep, monday],
  )

  const removeTopic = useCallback(
    (topicId: string) => mutatePrep(monday, (prep) => withTopicRemoved(prep, topicId)),
    [mutatePrep, monday],
  )

  const carryTopicToNextWeek = useCallback(
    async (topicId: string): Promise<boolean> => {
      const live = currentLedger(queryClient)
      const curKey = prepKeyOf(meetingId, monday)
      const curPrep = recordValue(live.meeting_preps, curKey)
      const found = curPrep?.topics?.find((t) => t.id === topicId)
      if (!found) return false
      const nextKey = prepKeyOf(meetingId, nextMonday)
      const nextPrep = recordValue(live.meeting_preps, nextKey) ?? emptyPrep(meetingId, nextMonday)
      return writeLedger(queryClient, [
        setRecord('meeting_preps', nextKey, withTopicAdded(nextPrep, { ...found, id: newLedgerId(), discussed: false })),
      ])
    },
    [queryClient, meetingId, monday, nextMonday],
  )

  const promoteToStanding = useCallback(
    async (topicId: string): Promise<boolean> => {
      const live = currentLedger(queryClient)
      const currentMeeting = recordValue(live.leadership_meetings, meetingId)
      const key = prepKeyOf(meetingId, monday)
      const currentPrep = recordValue(live.meeting_preps, key)
      if (!currentMeeting || !currentPrep) return false
      const next = promoteTopicToStanding(currentMeeting, currentPrep, topicId, newLedgerId())
      if (!next) return false
      return writeLedger(queryClient, [
        setRecord('leadership_meetings', meetingId, next.meeting),
        setRecord('meeting_preps', key, next.prep),
      ])
    },
    [queryClient, meetingId, monday],
  )

  const captureDecision = useCallback(
    async (chapterId: string, text: string): Promise<boolean> => {
      const trimmed = text.trim()
      if (!trimmed) return false
      const live = currentLedger(queryClient)
      const currentMeeting = recordValue(live.leadership_meetings, meetingId)
      const key = prepKeyOf(meetingId, monday)
      const currentPrep = recordValue(live.meeting_preps, key) ?? emptyPrep(meetingId, monday)
      const logId = newLedgerId()
      const today = toLocalDate(new Date())
      const logEntry: LogValue = {
        kind: 'decision',
        text: trimmed,
        at: today,
        group: currentMeeting?.group_label ?? null,
      }
      const nextPrep = withDecisionAdded(currentPrep, {
        id: newLedgerId(),
        chapter_id: chapterId,
        text: trimmed,
        at: new Date().toISOString(),
        log_id: logId,
      })
      return writeLedger(queryClient, [
        setRecord('log', logId, logEntry),
        setRecord('meeting_preps', key, nextPrep),
      ])
    },
    [queryClient, meetingId, monday],
  )

  const removeDecision = useCallback(
    async (decisionId: string): Promise<boolean> => {
      const live = currentLedger(queryClient)
      const key = prepKeyOf(meetingId, monday)
      const currentPrep = recordValue(live.meeting_preps, key)
      if (!currentPrep) return false
      const found = currentPrep.decisions?.find((d) => d.id === decisionId)
      const ops = [setRecord('meeting_preps', key, withDecisionRemoved(currentPrep, decisionId))]
      if (found?.log_id && recordValue(live.log, found.log_id)) {
        ops.push(setRecord('log', found.log_id, null))
      }
      return writeLedger(queryClient, ops)
    },
    [queryClient, meetingId, monday],
  )

  /**
   * Captures an action during a meeting: parses with Vicu's quick-add + Pro promise parser,
   * creates a real Vikunja task (with group/person/work labels + Pro promise), and records
   * the action under the active chapter so it shows inline and in exported Minutes.
   */
  const captureAction = useCallback(
    async (chapterId: string, rawInput: string): Promise<'saved' | 'no-inbox' | false> => {
      const trimmed = rawInput.trim()
      if (!trimmed) return false
      const parserCfg = { ...getParserConfig(config ?? {}), enabled: true, pro: true }
      const parsed = parse(trimmed, parserCfg, new Date(), [], people)
      const title = parsed.title.trim() || trimmed
      const inbox = config?.inbox_project_id

      let createdTaskId: number | null = null
      const parsedPersonName = parsed.person
        ? (parsed.person.id === null
            ? parsed.person.name
            : (labels.find((l) => l.id === parsed.person!.id)?.title ?? null))
        : null
      let ownerDisplay: string | null =
        parsed.person && !parsed.person.mine && parsedPersonName ? `$${parsedPersonName}` : null

      if (inbox) {
        const explicitLabels: Label[] = []
        const groupLabelId = meeting?.value.group_label ?? null
        if (groupLabelId) {
          const gl = labels.find((l) => l.id === groupLabelId)
          if (gl) explicitLabels.push(gl)
        }

        // Resolve or create person label if `$Name` was typed
        let personId = proPersonLabelId(parsed)
        let resolvedParsed = parsed
        if (parsed.person && parsed.person.id === null) {
          const newName = parsed.person.name
          const existing = labels.find((l) => l.title.toLowerCase() === newName.toLowerCase())
          if (existing) {
            personId = existing.id
            explicitLabels.push(existing)
            void prefs.setPerson(existing.id, true)
          } else {
            const created = await createLabel.mutateAsync({ title: newName }).catch(() => null)
            if (created) {
              personId = created.id
              explicitLabels.push(created)
              void prefs.setPerson(created.id, true)
            }
          }
          if (personId !== null) {
            resolvedParsed = { ...parsed, person: { id: personId, mine: parsed.person.mine } }
          }
        } else if (personId !== null) {
          const pl = labels.find((l) => l.id === personId)
          if (pl && !explicitLabels.some((l) => l.id === pl.id)) explicitLabels.push(pl)
        }

        // Apply work label automatically if in Work mode
        const workLabelId = workMode.labelForNewTask({ project_id: inbox, labels: explicitLabels })
        if (workLabelId !== null) {
          const wl = labels.find((l) => l.id === workLabelId)
          if (wl && !explicitLabels.some((l) => l.id === wl.id)) explicitLabels.push(wl)
        }

        const dueIso = parsed.dueDate
          ? (parsed.dueHasTime ? parsed.dueDate.toISOString() : dateOnlyDue(toLocalDate(parsed.dueDate)))
          : undefined
        let payload: CreateTaskPayload = {
          title,
          ...(dueIso ? { due_date: dueIso } : {}),
          ...(parsed.priority ? { priority: parsed.priority } : {}),
        }
        payload = withDefaultReminder(withProFields(payload, resolvedParsed), config ?? null)
        const extras = buildCreateExtras({
          explicitLabels,
          parsedLabelNames: parsed.labels,
          knownLabels: labels,
          attachments: [],
          description: '',
        })
        const task = await createTask.mutateAsync({ projectId: inbox, task: payload, extras })
        createdTaskId = task.id
        const attachedIds = new Set<number>()
        if (!isTempTaskId(task.id)) {
          for (const lbl of explicitLabels) {
            attachedIds.add(lbl.id)
            addLabel.mutate({ taskId: task.id, labelId: lbl.id })
          }
          for (const name of parsed.labels) {
            const existing = labels.find((l) => l.title.toLowerCase() === name.toLowerCase())
            const label = existing ?? (await createLabel.mutateAsync({ title: name }).catch(() => null))
            if (label && !attachedIds.has(label.id)) {
              attachedIds.add(label.id)
              addLabel.mutate({ taskId: task.id, labelId: label.id })
            }
          }
        }
        const allLabelIds = [...explicitLabels.map((l) => l.id), ...attachedIds]
        await finishProCapture(queryClient, task, resolvedParsed, {
          group: groupLabelOf(allLabelIds, groups.labelIds),
        })
        if (parsed.person?.mine) ownerDisplay = null
      }

      const dueLocal = parsed.dueDate ? toLocalDate(parsed.dueDate) : null
      const recorded = await mutatePrep(monday, (prep) =>
        withActionAdded(prep, {
          id: newLedgerId(),
          chapter_id: chapterId,
          title,
          owner: ownerDisplay,
          due: dueLocal,
          task_id: createdTaskId,
          at: new Date().toISOString(),
        }),
      )
      if (!recorded) return false
      return inbox ? 'saved' : 'no-inbox'
    },
    [
      config,
      people,
      meeting,
      labels,
      prefs,
      createLabel,
      workMode,
      createTask,
      addLabel,
      queryClient,
      groups.labelIds,
      mutatePrep,
      monday,
    ],
  )

  const removeAction = useCallback(
    (actionId: string) => mutatePrep(monday, (prep) => withActionRemoved(prep, actionId)),
    [mutatePrep, monday],
  )

  return {
    on: pro.on,
    meeting,
    resolved,
    monday,
    updateStanding,
    addTopic,
    updateTopic,
    removeTopic,
    carryTopicToNextWeek,
    promoteToStanding,
    captureDecision,
    removeDecision,
    captureAction,
    removeAction,
  }
}

export function defaultNewLeadershipMeeting(): LeadershipMeetingValue {
  return {
    name: '',
    schedule: '',
    group_label: null,
    chapters: [
      {
        id: newLedgerId(),
        title: t('pro.leadershipMeetings.defaults.chapterPeople'),
        minutes: 10,
        standing: [{ id: newLedgerId(), title: t('pro.leadershipMeetings.defaults.topicUpdates'), live: null }],
      },
      {
        id: newLedgerId(),
        title: t('pro.leadershipMeetings.defaults.chapterOperations'),
        minutes: 15,
        standing: [{ id: newLedgerId(), title: t('pro.leadershipMeetings.defaults.topicDeviations'), live: 'deviations' }],
      },
      {
        id: newLedgerId(),
        title: t('pro.leadershipMeetings.defaults.chapterDecisions'),
        minutes: 15,
        standing: [{ id: newLedgerId(), title: t('pro.leadershipMeetings.defaults.topicOverdue'), live: 'overdue_actions' }],
      },
    ],
  }
}
