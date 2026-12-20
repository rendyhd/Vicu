import { useMemo, useState } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'
import { ClipboardCheck, Plus } from 'lucide-react'
import { ReadingScroll } from '@/components/layout/ReadingScroll'
import { Checkbox } from '@/components/shared/Checkbox'
import { Button } from '@/components/shared/Button'
import { EmptyState } from '@/components/shared/EmptyState'
import { ProOffNotice } from '@/components/pro/ProOffNotice'
import {
  FlagDeviationDialog,
  StandardWorkEditorDialog,
  UpdateStandardDialog,
} from '@/components/pro/StandardWorkDialogs'
import { useStandardWork } from '@/hooks/use-standard-work'
import { toast, UNDO_TOAST_MS } from '@/stores/toast-store'
import { cn } from '@/lib/cn'
import type { StandardWorkCadence } from '../../../shared/pro/ledger'
import {
  STANDARD_CADENCES,
  cadenceOf,
  isRunCompleted,
  monthRuleOf,
  recentHistory,
  runOf,
  type HistoryCell,
  type StandardWorkItem,
} from '../../../shared/pro/standard-work'

function dotTone(cell: HistoryCell): string {
  if (cell === 'done') return 'bg-status-done'
  if (cell === 'deviation') return 'bg-status-today'
  if (cell === 'miss') return 'bg-status-overdue'
  if (cell === 'ooo') return 'bg-border'
  return 'border border-border bg-transparent'
}

/**
 * Leader Standard Work (Pro · Work mode): Daily (Workdays), Weekly, and Monthly rhythms built
 * around a living written method, Gemba deviation capture, and PDCA improvements.
 * Flat Vicu rows that open into a single card on click.
 */
export function StandardWorkView() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const sw = useStandardWork()
  const [cadence, setCadence] = useState<StandardWorkCadence>('daily')
  const [openId, setOpenId] = useState<string | null>(null)
  const [editing, setEditing] = useState<StandardWorkItem | 'new' | null>(null)
  const [flagging, setFlagging] = useState<StandardWorkItem | null>(null)
  const [bumping, setBumping] = useState<StandardWorkItem | null>(null)
  const [pdcaDraft, setPdcaDraft] = useState('')
  const [addingPdcaFor, setAddingPdcaFor] = useState<string | null>(null)

  const filtered = useMemo(
    () => sw.items.filter((item) => cadenceOf(item.value.cadence) === cadence),
    [sw.items, cadence],
  )
  const dailyItems = useMemo(
    () => sw.items.filter((item) => cadenceOf(item.value.cadence) === 'daily'),
    [sw.items],
  )
  const activeDailyItems = useMemo(
    () => dailyItems.filter((item) => runOf(item.value, sw.today)?.status !== 'ooo'),
    [dailyItems, sw.today],
  )
  const dailyDone = useMemo(
    () => activeDailyItems.filter((item) => isRunCompleted(runOf(item.value, sw.today))).length,
    [activeDailyItems, sw.today],
  )

  if (!sw.on) return <ProOffNotice title={t('pro.standardWork.title')} />

  const weekdayLabel = (wd: number | null | undefined): string => {
    if (wd === 1) return t('pro.standardWork.weekdays.mon')
    if (wd === 2) return t('pro.standardWork.weekdays.tue')
    if (wd === 3) return t('pro.standardWork.weekdays.wed')
    if (wd === 4) return t('pro.standardWork.weekdays.thu')
    if (wd === 5) return t('pro.standardWork.weekdays.fri')
    if (wd === 6) return t('pro.standardWork.weekdays.sat')
    if (wd === 7) return t('pro.standardWork.weekdays.sun')
    return t('pro.standardWork.dialog.anyWorkday')
  }

  const whenText = (item: StandardWorkItem): string => {
    const c = cadenceOf(item.value.cadence)
    if (c === 'daily') return item.value.time || t('pro.standardWork.cadence.workdays')
    if (c === 'weekly') return weekdayLabel(item.value.weekday)
    const rule = monthRuleOf(item.value.month_rule)
    if (rule === 'first_workday') return t('pro.standardWork.monthRule.firstWorkday')
    if (rule === 'last_workday') return t('pro.standardWork.monthRule.lastWorkday')
    return t('pro.standardWork.monthRule.dayShort', { day: item.value.month_day ?? 1 })
  }

  const cadenceLabel = (c: StandardWorkCadence): string => {
    if (c === 'daily') return t('pro.standardWork.cadence.daily')
    if (c === 'weekly') return t('pro.standardWork.cadence.weekly')
    return t('pro.standardWork.cadence.monthly')
  }

  const handleOoo = async () => {
    const undo = await sw.markDayOutOfOffice()
    if (undo) {
      toast.success(t('pro.standardWork.oooDone'), {
        durationMs: UNDO_TOAST_MS,
        action: { label: t('app.undo'), onAction: () => void undo() },
      })
    }
  }

  const submitPdca = async (id: string) => {
    const ok = await sw.addPdca(id, pdcaDraft)
    if (ok) {
      setPdcaDraft('')
      setAddingPdcaFor(null)
      toast.success(t('pro.standardWork.pdcaSaved'))
    }
  }

  return (
    <ReadingScroll>
      <div className="mx-auto w-full max-w-[740px] space-y-6 px-6 py-7" data-pro-standard-work>
        {/* Calm Page Header */}
        <header className="space-y-1.5">
          <div className="flex items-center justify-between gap-4">
            <h1 className="text-page-title text-text">{t('pro.standardWork.title')}</h1>
            <div className="flex items-center gap-2">
              {dailyItems.length > 0 && (
                <button
                  type="button"
                  onClick={() => void handleOoo()}
                  className="rounded-control px-2.5 py-1 text-meta text-text-secondary transition-colors duration-fade-fast hover:bg-bg-hover hover:text-text"
                >
                  {t('pro.standardWork.outOfOffice')}
                </button>
              )}
              <Button variant="secondary" onClick={() => setEditing('new')}>
                <Plus className="mr-1 h-3.5 w-3.5" aria-hidden />
                {t('pro.standardWork.new')}
              </Button>
            </div>
          </div>
          <p className="text-meta text-text-secondary">
            {t('pro.standardWork.summary', {
              done: dailyDone,
              total: activeDailyItems.length,
              monthDone: sw.stability.doneWorkdays,
              monthTotal: sw.stability.totalWorkdays,
              pdca: sw.stability.openPdca,
            })}
          </p>
        </header>

        {/* Underline Cadence Tabs */}
        <div className="flex items-center gap-6 border-b border-border" role="tablist">
          {STANDARD_CADENCES.map((c) => {
            const active = cadence === c
            return (
              <button
                key={c}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setCadence(c)}
                className={cn(
                  '-mb-px border-b-2 pb-2.5 text-meta transition-colors duration-fade-fast',
                  active
                    ? 'border-accent-blue font-semibold text-text'
                    : 'border-transparent text-text-secondary hover:text-text',
                )}
              >
                {cadenceLabel(c)}
              </button>
            )
          })}
        </div>

        {/* Flat Rows -> Click to expand into elevated card */}
        {filtered.length === 0 ? (
          <EmptyState
            icon={ClipboardCheck}
            title={t('pro.standardWork.emptyTitle')}
            subtitle={t('pro.standardWork.emptySubtitle')}
            action={
              <Button variant="primary" onClick={() => setEditing('new')}>
                {t('pro.standardWork.new')}
              </Button>
            }
          />
        ) : (
          <div className="space-y-1">
            {filtered.map((item) => {
              const run = runOf(item.value, sw.today)
              const done = isRunCompleted(run)
              const ooo = run?.status === 'ooo'
              const checkedSteps = new Set(run?.checked_steps ?? [])
              const history = recentHistory(item.value, sw.today, sw.workdays)
              const open = openId === item.id
              const openPdca = (item.value.pdca ?? []).filter((p) => !p.resolved)
              const recentDevs = (item.value.deviations ?? []).slice(0, 3)

              if (!open) {
                return (
                  <div
                    key={item.id}
                    className="flex items-center gap-3 rounded-card px-2.5 py-2.5 transition-colors duration-fade-fast hover:bg-bg-hover"
                  >
                    <Checkbox
                      checked={done}
                      onChange={() => void sw.toggleDone(item.id)}
                      aria-label={item.value.title}
                    />
                    <button
                      type="button"
                      onClick={() => setOpenId(item.id)}
                      className="flex min-w-0 flex-1 items-center gap-3 text-left focus:outline-none focus-visible:underline"
                    >
                      <div className="min-w-0 flex-1">
                        <div className={cn('truncate text-task-title text-text', (done || ooo) && 'line-through text-text-secondary')}>
                          {item.value.title}
                        </div>
                        <div className="text-meta text-text-secondary">
                          {whenText(item)}
                          {item.value.duration ? ` · ${item.value.duration}m` : ''}
                          {` · v${item.value.version}`}
                          {ooo ? ` · ${t('pro.standardWork.oooTag')}` : ''}
                        </div>
                      </div>
                      <div className="hidden items-center gap-1 sm:flex" aria-hidden>
                        {history.map((cell, i) => (
                          <span key={i} className={cn('h-1.5 w-1.5 rounded-full', dotTone(cell))} />
                        ))}
                      </div>
                    </button>
                  </div>
                )
              }

              return (
                <div key={item.id} className="my-2 space-y-4 rounded-card border border-border bg-bg-card p-4">
                  <div className="flex items-start gap-3">
                    <div className="pt-0.5">
                      <Checkbox
                        checked={done}
                        onChange={() => void sw.toggleDone(item.id)}
                        aria-label={item.value.title}
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => setOpenId(null)}
                          className={cn('text-left text-card-title text-text', done && 'line-through text-text-secondary')}
                        >
                          {item.value.title}
                        </button>
                        <div className="flex items-center gap-3 text-meta">
                          <button type="button" onClick={() => setEditing(item)} className="text-text-secondary hover:text-text">
                            {t('pro.standardWork.edit')}
                          </button>
                          <button type="button" onClick={() => setOpenId(null)} className="text-text-secondary hover:text-text">
                            {t('pro.standardWork.done')}
                          </button>
                        </div>
                      </div>
                      <div className="mt-0.5 text-meta text-text-secondary">
                        {whenText(item)}
                        {item.value.duration ? ` · ${item.value.duration}m` : ''}
                        {` · v${item.value.version} (${item.value.updated_on})`}
                        {item.value.reference ? ` · ${item.value.reference}` : ''}
                      </div>
                    </div>
                  </div>

                  {/* Written Best Known Method Steps */}
                  {item.value.steps.length > 0 && (
                    <div className="space-y-1.5 pl-7">
                      {item.value.steps.map((step, idx) => {
                        const checked = checkedSteps.has(step.id)
                        return (
                          <div key={step.id} className="flex items-start gap-2.5 py-0.5">
                            <Checkbox
                              checked={checked}
                              onChange={() => void sw.toggleStep(item.id, step.id)}
                              aria-label={step.text}
                            />
                            <span className={cn('text-meta text-text', checked && 'line-through text-text-secondary')}>
                              {idx + 1}. {step.text}
                            </span>
                          </div>
                        )
                      })}
                    </div>
                  )}

                  {/* Change note, deviations, PDCA ideas, linked meeting */}
                  <div className="space-y-1.5 pl-7 text-meta text-text-secondary">
                    {item.value.change_note && (
                      <div>
                        <span className="font-medium text-text">v{item.value.version}:</span> {item.value.change_note}
                      </div>
                    )}
                    {recentDevs.map((dev) => (
                      <div key={dev.id} className="text-status-today">
                        {t('pro.standardWork.deviationLine', { date: dev.at, text: dev.text })}
                      </div>
                    ))}
                    {openPdca.map((idea) => (
                      <div key={idea.id} className="flex items-center justify-between gap-2 text-accent-blue">
                        <span>{t('pro.standardWork.pdcaLine', { text: idea.text })}</span>
                        <button
                          type="button"
                          onClick={() => void sw.togglePdcaResolved(item.id, idea.id, true)}
                          className="text-caption text-text-secondary hover:text-text"
                        >
                          {t('pro.standardWork.resolvePdca')}
                        </button>
                      </div>
                    ))}
                    {item.value.linked_meeting && (
                      <div>
                        <button
                          type="button"
                          onClick={() =>
                            void navigate({
                              to: '/leadership-meeting/$meetingId',
                              params: { meetingId: item.value.linked_meeting! },
                            })
                          }
                          className="text-accent-blue hover:underline"
                        >
                          {t('pro.standardWork.openLinkedMeeting')}
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Inline PDCA Composer */}
                  {addingPdcaFor === item.id && (
                    <div className="flex items-center gap-2 pl-7">
                      <input
                        value={pdcaDraft}
                        onChange={(e) => setPdcaDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault()
                            void submitPdca(item.id)
                          }
                          if (e.key === 'Escape') setAddingPdcaFor(null)
                        }}
                        placeholder={t('pro.standardWork.pdcaPlaceholder')}
                        autoFocus
                        className="flex-1 rounded-control border border-border bg-bg-page px-2.5 py-1 text-meta text-text focus:border-accent-blue focus:outline-none"
                      />
                      <Button variant="primary" onClick={() => void submitPdca(item.id)} disabled={!pdcaDraft.trim()}>
                        {t('common.add')}
                      </Button>
                    </div>
                  )}

                  {/* Quiet Footer Actions */}
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2.5 pl-7 text-meta">
                    <div className="flex flex-wrap items-center gap-4">
                      <button type="button" onClick={() => setFlagging(item)} className="text-text-secondary hover:text-text">
                        {t('pro.standardWork.flagDeviation')}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setAddingPdcaFor(addingPdcaFor === item.id ? null : item.id)
                          setPdcaDraft('')
                        }}
                        className="text-text-secondary hover:text-text"
                      >
                        {t('pro.standardWork.addPdca')}
                      </button>
                      <button type="button" onClick={() => setBumping(item)} className="font-medium text-accent-blue hover:underline">
                        {t('pro.standardWork.updateToVersion', { version: item.value.version + 1 })}
                      </button>
                    </div>
                    <div className="flex items-center gap-1" aria-hidden>
                      {history.map((cell, i) => (
                        <span key={i} className={cn('h-1.5 w-1.5 rounded-full', dotTone(cell))} />
                      ))}
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>

      {editing && (
        <StandardWorkEditorDialog
          standard={editing === 'new' ? null : editing}
          defaultCadence={cadence}
          today={sw.today}
          onSave={sw.saveStandard}
          onDelete={sw.deleteStandard}
          onClose={() => setEditing(null)}
        />
      )}

      {flagging && (
        <FlagDeviationDialog
          standard={flagging}
          onSubmit={async (input) => {
            const ok = await sw.flagDeviation(flagging.id, input)
            if (ok) {
              toast.success(
                input.pushToMeeting
                  ? t('pro.standardWork.deviationPushed')
                  : t('pro.standardWork.deviationLogged'),
              )
            }
            return ok
          }}
          onClose={() => setFlagging(null)}
        />
      )}

      {bumping && (
        <UpdateStandardDialog
          standard={bumping}
          onSubmit={async (update) => {
            const ok = await sw.bumpVersion(bumping.id, update)
            if (ok) toast.success(t('pro.standardWork.versionUpdated', { version: bumping.value.version + 1 }))
            return ok
          }}
          onClose={() => setBumping(null)}
        />
      )}
    </ReadingScroll>
  )
}
