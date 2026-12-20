import { useCallback, useMemo } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useDayKey } from '@/stores/day-store'
import { toLocalDate, type LocalDate } from '../../shared/due-dates'
import {
  ledgerSettings,
  recordValue,
  type StandardWorkCadence,
  type StandardWorkValue,
} from '../../shared/pro/ledger'
import { readWorkdays } from '../../shared/pro/working-days'
import {
  cadenceOf,
  isRunCompleted,
  isStandardDueToday,
  monthlyStability,
  recentStandardDeviations,
  runOf,
  standardsOf,
  withDeviationAdded,
  withOutOfOffice,
  withPdcaAdded,
  withPdcaResolved,
  withRunToggled,
  withStandardVersionBumped,
  withStepToggled,
} from '../../shared/pro/standard-work'
import { emptyPrep, prepKeyOf, withTopicAdded } from '../../shared/pro/leadership-meetings'
import { currentLedger, newLedgerId, setRecord, useProLedger, writeLedger } from './use-pro-ledger'
import { usePro } from './use-pro'

export function useStandardWork() {
  const pro = usePro()
  const { ledger } = useProLedger()
  const queryClient = useQueryClient()
  const dayKey = useDayKey()
  const today: LocalDate = useMemo(() => toLocalDate(new Date()), [dayKey])
  const workdays = useMemo(() => readWorkdays(ledgerSettings(ledger).workdays), [ledger])
  const items = useMemo(() => (pro.on ? standardsOf(ledger) : []), [pro.on, ledger])

  const dueToday = useMemo(
    () => items.filter((item) => isStandardDueToday(item.value, today, workdays)),
    [items, today, workdays],
  )
  const dailyRemaining = useMemo(
    () =>
      items.filter(
        (item) =>
          cadenceOf(item.value.cadence) === 'daily' &&
          isStandardDueToday(item.value, today, workdays) &&
          !isRunCompleted(runOf(item.value, today)),
      ).length,
    [items, today, workdays],
  )
  const stability = useMemo(() => monthlyStability(items, today, workdays), [items, today, workdays])
  const recentDeviations = useMemo(() => recentStandardDeviations(items, today, 7), [items, today])

  const saveStandard = useCallback(
    async (id: string | null, value: StandardWorkValue): Promise<string | null> => {
      const targetId = id || newLedgerId()
      const ok = await writeLedger(queryClient, [setRecord('standards', targetId, value)])
      return ok ? targetId : null
    },
    [queryClient],
  )

  const deleteStandard = useCallback(
    async (id: string): Promise<boolean> => writeLedger(queryClient, [setRecord('standards', id, null)]),
    [queryClient],
  )

  const mutateOne = useCallback(
    async (id: string, transform: (current: StandardWorkValue) => StandardWorkValue): Promise<boolean> => {
      const current = recordValue(currentLedger(queryClient).standards, id)
      if (!current) return false
      return writeLedger(queryClient, [setRecord('standards', id, transform(current))])
    },
    [queryClient],
  )

  const toggleDone = useCallback(
    (id: string) => mutateOne(id, (cur) => withRunToggled(cur, today, new Date().toISOString())),
    [mutateOne, today],
  )

  const toggleStep = useCallback(
    (id: string, stepId: string) => mutateOne(id, (cur) => withStepToggled(cur, today, stepId)),
    [mutateOne, today],
  )

  const markDayOutOfOffice = useCallback(async (): Promise<(() => Promise<boolean>) | null> => {
    const live = standardsOf(currentLedger(queryClient)).filter((item) => cadenceOf(item.value.cadence) === 'daily')
    if (live.length === 0) return () => Promise.resolve(true)
    const previous = live.map((item) => ({ id: item.id, value: item.value }))
    const nowIso = new Date().toISOString()
    const ok = await writeLedger(
      queryClient,
      live.map((item) => setRecord('standards', item.id, withOutOfOffice(item.value, today, nowIso))),
    )
    if (!ok) return null
    return () =>
      writeLedger(
        queryClient,
        previous.map((item) => setRecord('standards', item.id, item.value)),
      )
  }, [queryClient, today])

  const flagDeviation = useCallback(
    async (
      id: string,
      input: { text: string; pushToMeeting?: { meetingId: string; chapterId: string } | null },
    ): Promise<boolean> => {
      const trimmed = input.text.trim()
      if (!trimmed) return false
      const live = currentLedger(queryClient)
      const current = recordValue(live.standards, id)
      if (!current) return false
      const nowIso = new Date().toISOString()
      const nextStandard = withDeviationAdded(
        current,
        today,
        {
          id: newLedgerId(),
          at: today,
          text: trimmed,
          meeting_id: input.pushToMeeting?.meetingId ?? null,
        },
        nowIso,
      )
      const ops = [setRecord('standards', id, nextStandard)]
      if (input.pushToMeeting) {
        const key = prepKeyOf(input.pushToMeeting.meetingId, today)
        const prep = recordValue(live.meeting_preps, key) ?? emptyPrep(input.pushToMeeting.meetingId, today)
        const nextPrep = withTopicAdded(prep, {
          id: newLedgerId(),
          chapter_id: input.pushToMeeting.chapterId,
          title: trimmed,
          kind: 'escalate',
          notes: `${current.title} (v${current.version})`,
          ready: true,
          discussed: false,
          source: 'standard_work',
        })
        ops.push(setRecord('meeting_preps', key, nextPrep))
      }
      return writeLedger(queryClient, ops)
    },
    [queryClient, today],
  )

  const addPdca = useCallback(
    (id: string, text: string) => {
      const trimmed = text.trim()
      if (!trimmed) return Promise.resolve(false)
      return mutateOne(id, (cur) => withPdcaAdded(cur, { id: newLedgerId(), at: today, text: trimmed }))
    },
    [mutateOne, today],
  )

  const togglePdcaResolved = useCallback(
    (id: string, ideaId: string, resolved: boolean) =>
      mutateOne(id, (cur) => withPdcaResolved(cur, ideaId, resolved ? today : null)),
    [mutateOne, today],
  )

  const bumpVersion = useCallback(
    (id: string, update: { steps: StandardWorkValue['steps']; changeNote: string }) =>
      mutateOne(id, (cur) => withStandardVersionBumped(cur, { ...update, today })),
    [mutateOne, today],
  )

  return {
    on: pro.on,
    items,
    today,
    workdays,
    dueToday,
    dailyRemaining,
    stability,
    recentDeviations,
    saveStandard,
    deleteStandard,
    toggleDone,
    toggleStep,
    markDayOutOfOffice,
    flagDeviation,
    addPdca,
    togglePdcaResolved,
    bumpVersion,
  }
}

export function defaultNewStandard(cadence: StandardWorkCadence, today: LocalDate): StandardWorkValue {
  return {
    title: '',
    cadence,
    weekday: cadence === 'weekly' ? 5 : null,
    month_rule: cadence === 'monthly' ? 'first_workday' : null,
    month_day: null,
    time: null,
    duration: 15,
    reference: null,
    linked_meeting: null,
    version: 1,
    updated_on: today,
    change_note: null,
    steps: [],
  }
}
