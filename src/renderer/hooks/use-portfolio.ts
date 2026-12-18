import { useCallback, useMemo } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { currentLedger, newLedgerId, restoreRecords, setRecord, useProLedger, writeLedger } from './use-pro-ledger'
import { useProjects } from './use-projects'
import { toast } from '@/stores/toast-store'
import { t } from '../../shared/i18n'
import { toLocalDate } from '../../shared/due-dates'
import { recordValue, type InitiativeValue, type LedgerCollection, type LogValue } from '../../shared/pro/ledger'
import type { ProLedgerOperation } from '../../shared/pro/ledger-ipc'
import { capState, moveRank, parkedValue, rankedInitiatives, unparkedValue } from '../../shared/pro/portfolio'

/**
 * The portfolio (cross-app semantics 21.10): initiatives, their rank, the cap, parking and the log.
 * Every change is a ledger write with Undo; parking is logged as a decision, a rank change is not.
 */
export function usePortfolio() {
  const queryClient = useQueryClient()
  const { ledger } = useProLedger()
  const { data: projects } = useProjects()
  const titleOf = useCallback((id: number) => projects?.all.find((project) => project.id === id)?.title ?? t('pro.portfolio.fallbackTitle'), [projects?.all])

  const write = useCallback(async (message: string, build: (ops: ProLedgerOperation[], touch: (collection: LedgerCollection, id: string | number, value: unknown) => void) => void) => {
    const before = currentLedger(queryClient)
    const touched: Array<{ collection: LedgerCollection; id: string }> = []
    const operations: ProLedgerOperation[] = []
    build(operations, (collection, id, value) => {
      touched.push({ collection, id: String(id) })
      operations.push(setRecord(collection, id, value))
    })
    if (!operations.length) return
    if (await writeLedger(queryClient, operations)) {
      toast.success(message, { action: { label: t('pro.portfolio.undo'), onAction: () => void writeLedger(queryClient, restoreRecords(before, touched)) } })
    }
  }, [queryClient])

  const log = (touch: (collection: LedgerCollection, id: string | number, value: unknown) => void, entry: Omit<LogValue, 'at'>) =>
    touch('log', newLedgerId(), { ...entry, at: toLocalDate(new Date()) })

  return useMemo(() => {
    const value = (projectId: number) => recordValue(currentLedger(queryClient).initiatives, projectId)
    return {
      ledger,
      ranked: rankedInitiatives(ledger),
      cap: capState(ledger),
      titleOf,
      initiative: (projectId: number) => recordValue(ledger.initiatives, projectId),
      /** Makes a project an initiative, last in rank; at the cap the caller parks one first. */
      start: (projectId: number) =>
        write(t('pro.portfolio.isInitiative', { title: titleOf(projectId) }), (_ops, touch) => {
          const current = value(projectId)
          touch('initiatives', projectId, { ...(current ?? {}), status: 'active', rank: rankedInitiatives(currentLedger(queryClient)).length + 1 })
        }),
      update: (projectId: number, change: Partial<InitiativeValue>, message = t('pro.portfolio.saved')) =>
        write(message, (_ops, touch) => touch('initiatives', projectId, { ...(value(projectId) ?? { status: 'active' }), ...change })),
      move: (projectId: number, toIndex: number) =>
        write(t('pro.portfolio.movedTo', { title: titleOf(projectId), position: toIndex + 1 }), (_ops, touch) => {
          const ranks = moveRank(currentLedger(queryClient), projectId, toIndex)
          for (const [id, rank] of Object.entries(ranks)) {
            const current = value(Number(id))
            if (current && current.rank !== rank) touch('initiatives', id, { ...current, rank })
          }
        }),
      park: (projectId: number, reason: string) =>
        write(t('pro.portfolio.parked', { title: titleOf(projectId) }), (_ops, touch) => {
          const current = value(projectId)
          if (!current) return
          touch('initiatives', projectId, parkedValue(current, toLocalDate(new Date()), reason))
          // i18n-ignore: written to the ledger as a log entry (a decision), not shown as a message
          log(touch, { kind: 'decision', text: `Parked ${titleOf(projectId)}${reason.trim() ? `: ${reason.trim()}` : ''}`, initiative: projectId })
        }),
      unpark: (projectId: number) =>
        write(t('pro.portfolio.activeAgain', { title: titleOf(projectId) }), (_ops, touch) => {
          const current = value(projectId)
          if (current) touch('initiatives', projectId, unparkedValue(currentLedger(queryClient), current))
        }),
      close: (projectId: number) =>
        write(t('pro.portfolio.closed', { title: titleOf(projectId) }), (_ops, touch) => {
          const current = value(projectId)
          if (!current) return
          const next: InitiativeValue = { ...current, status: 'closed', closed_on: toLocalDate(new Date()) }
          delete next.rank
          touch('initiatives', projectId, next)
        }),
      stop: (projectId: number) =>
        write(t('pro.portfolio.noLonger', { title: titleOf(projectId) }), (_ops, touch) => touch('initiatives', projectId, null)),
      addLog: (entry: Omit<LogValue, 'at'>) => write(entry.kind === 'value' ? t('pro.portfolio.valueNoted') : entry.kind === 'decision' ? t('pro.portfolio.decisionNoted') : t('pro.portfolio.noted'), (_ops, touch) => log(touch, entry)),
      setRecordValue: (collection: LedgerCollection, id: string, next: unknown, message: string) => write(message, (_ops, touch) => touch(collection, id, next)),
    }
  }, [ledger, titleOf, write, queryClient])
}
