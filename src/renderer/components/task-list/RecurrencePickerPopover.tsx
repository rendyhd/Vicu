import { useEffect, useRef, useState, type RefObject } from 'react'
import { useTranslation } from 'react-i18next'
import { Ban, Check, ChevronLeft, ChevronRight, Minus, Plus, SlidersHorizontal } from 'lucide-react'
import { cn } from '@/lib/cn'
import { formatWeekdayDate } from '@/lib/date-display'
import { weekdayName } from '@/lib/pattern-words'
import {
  QUICK_PRESETS,
  completionAllowed,
  detectPickerPreset,
  detectRecurrencePreset,
  draftAnchor,
  draftFromRecurrence,
  draftNextDays,
  dueLocalDateOf,
  formatDraftSummary,
  formatPresetHints,
  formatRecurrenceChipLabel,
  maxDraftInterval,
  presetChange,
  recurrenceFromDraft,
  type MonthDayKind,
  type QuickPreset,
  type RecurrenceChange,
  type RecurrenceDraft,
  type RecurrenceEndKind,
  type RecurrenceUnit,
} from '@/lib/recurrence'
import { useAvailability } from '@/hooks/use-availability'
import { useDateFormat } from '@/hooks/use-date-format'
import { useProPrefs } from '@/hooks/use-pro-prefs'
import { useWeekStart } from '@/hooks/use-week-start'
import { Checkbox } from '../shared/Checkbox'
import { Popover, type PopoverCloseReason } from '../overlay/Popover'
import type { LocalDate } from '../../../shared/due-dates'
import type { TranslationKey } from '../../../shared/i18n'
import { isWorkingWeek, type RepeatPattern } from '../../../shared/repeat-pattern'
import type { WeekStart } from '../../../shared/week-start'

interface RecurrencePickerPopoverProps {
  anchorRef: RefObject<HTMLElement | null>
  repeatAfter: number
  repeatMode: number
  /** The set days beside the repeat (cross-app semantics section 27), or null. */
  pattern?: RepeatPattern | null
  /** The repeat picked, with its set days and the due date when that moves. */
  onRecurrenceChange: (change: RecurrenceChange) => void
  onClose: (reason?: PopoverCloseReason) => void
  /** Task's current due date, for contextual preset hints and summary. */
  dueDate?: string | null
  /** The task, for Pro's repeat rule (ends and skip missed dates); without one Pro rules are omitted. */
  taskId?: number
}

const PRESET_LABELS: Record<QuickPreset, TranslationKey> = {
  daily: 'task.recurrence.daily',
  weekdays: 'task.recurrence.everyWeekday',
  weekly: 'task.recurrence.weekly',
  monthly: 'task.recurrence.monthly',
  lastWorking: 'task.recurrence.lastWorkingDay',
  yearly: 'task.recurrence.yearly',
}

const MONTH_KINDS: { key: MonthDayKind; label: TranslationKey }[] = [
  { key: 'date', label: 'task.recurrence.kindDate' },
  { key: 'weekday', label: 'task.recurrence.kindWeekday' },
  { key: 'working', label: 'task.recurrence.kindWorking' },
]

const WEEKS_OF_MONTH: { key: number; label: TranslationKey }[] = [
  { key: 1, label: 'task.recurrence.first' },
  { key: 2, label: 'task.recurrence.second' },
  { key: 3, label: 'task.recurrence.third' },
  { key: 4, label: 'task.recurrence.fourth' },
  { key: -1, label: 'task.recurrence.last' },
]

const WORKING_DAYS_OF_MONTH: { key: number; label: TranslationKey }[] = [
  { key: 1, label: 'task.recurrence.firstWorkingDay' },
  { key: -1, label: 'task.recurrence.lastWorkingDay' },
]

const FIRST_WEEKDAY: Record<WeekStart, number> = { sunday: 0, monday: 1, saturday: 6 }

/** One of a row of choices that is filled when picked: a weekday, a date. */
function DayButton({ picked, label, name, className, onClick }: { picked: boolean; label: string; name?: string; className?: string; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={picked}
      aria-label={name}
      onClick={onClick}
      className={cn(
        'rounded-control border text-meta transition-colors duration-fade-fast',
        picked ? 'border-accent-fill bg-accent-fill text-on-accent' : 'border-border bg-bg-page text-text hover:bg-bg-hover',
        className,
      )}
    >
      {label}
    </button>
  )
}

/** One of a few named choices, outlined when picked: "First", "Last working day". */
function ChoiceButton({ picked, label, className, onClick }: { picked: boolean; label: string; className?: string; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={picked}
      onClick={onClick}
      className={cn(
        'rounded-control border text-meta transition-colors duration-fade-fast',
        picked ? 'border-accent-blue bg-bg-selected text-accent-blue' : 'border-border bg-bg-page text-text hover:bg-bg-hover',
        className,
      )}
    >
      {label}
    </button>
  )
}

const END_CHOICES: { key: RecurrenceEndKind; label: TranslationKey }[] = [
  { key: 'never', label: 'pro.repeat.never' },
  { key: 'until', label: 'pro.repeat.onDate' },
  { key: 'count', label: 'pro.repeat.after' },
]

export function RecurrencePickerPopover({
  anchorRef,
  repeatAfter,
  repeatMode,
  pattern = null,
  onRecurrenceChange,
  onClose,
  dueDate,
  taskId,
}: RecurrencePickerPopoverProps) {
  const { t, i18n } = useTranslation()
  const { on: availabilityOn } = useAvailability()
  const prefs = useProPrefs()
  const dateFormat = useDateFormat()
  const locale = dateFormat.locale || i18n.language || 'en-US'

  const proAvailable = availabilityOn && taskId !== undefined && taskId > 0
  const currentRule = proAvailable ? prefs.repeatRule(taskId) : null
  const hasRecurrence = detectRecurrencePreset(repeatAfter, repeatMode) !== 'none'
  const activePreset = detectPickerPreset(repeatAfter, repeatMode, currentRule, proAvailable, pattern)

  const [view, setView] = useState<'quick' | 'custom'>('quick')
  const [draft, setDraft] = useState<RecurrenceDraft>(() =>
    draftFromRecurrence(repeatAfter, repeatMode, currentRule, undefined, pattern, dueDate),
  )
  const [intervalText, setIntervalText] = useState(() => String(draft.interval))
  const [countText, setCountText] = useState(() => String(draft.count))
  const customBackRef = useRef<HTMLButtonElement>(null)
  const customButtonRef = useRef<HTMLButtonElement>(null)
  const prevViewRef = useRef<'quick' | 'custom'>(view)

  useEffect(() => {
    if (prevViewRef.current === view) return
    prevViewRef.current = view
    if (view === 'custom') customBackRef.current?.focus()
    else customButtonRef.current?.focus()
  }, [view])

  const firstWeekday = FIRST_WEEKDAY[useWeekStart()]
  const weekdays = [0, 1, 2, 3, 4, 5, 6].map((n) => (firstWeekday + n) % 7)

  const hints = formatPresetHints(dueDate, t, locale, pattern)
  const chipLabel = formatRecurrenceChipLabel(repeatAfter, repeatMode, currentRule, proAvailable, t, locale, undefined, pattern)

  const openCustom = () => {
    const nextDraft = draftFromRecurrence(repeatAfter, repeatMode, currentRule, undefined, pattern, dueDate)
    setDraft(nextDraft)
    setIntervalText(String(nextDraft.interval))
    setCountText(String(nextDraft.count))
    setView('custom')
  }

  const applyPreset = (preset: QuickPreset) => {
    onRecurrenceChange(presetChange(preset, dueDate, pattern))
    if (proAvailable && currentRule) {
      void prefs.setRepeatRule(taskId, null)
    }
    onClose()
  }

  const clearRecurrence = () => {
    onRecurrenceChange({ repeat_after: 0, repeat_mode: 0, pattern: null })
    if (proAvailable && currentRule) {
      void prefs.setRepeatRule(taskId, null)
    }
    onClose()
  }

  const saveCustom = () => {
    const { rule, ...change } = recurrenceFromDraft(draft, proAvailable, currentRule, dueDate)
    onRecurrenceChange(change)
    if (proAvailable) {
      void prefs.setRepeatRule(taskId, rule)
    }
    onClose()
  }

  const updateDraft = (patch: Partial<RecurrenceDraft>) => {
    setDraft((prev) => ({ ...prev, ...patch }))
  }

  const stepInterval = (delta: number) => {
    setDraft((prev) => {
      const next = Math.max(1, Math.min(maxDraftInterval(prev), Math.min(maxDraftInterval(prev), Math.round(prev.interval)) + delta))
      setIntervalText(String(next))
      return { ...prev, interval: next }
    })
  }

  const stepCount = (delta: number) => {
    setDraft((prev) => {
      const next = Math.max(1, Math.min(999, Math.round(prev.count) + delta))
      setCountText(String(next))
      return { ...prev, count: next }
    })
  }

  const toggleDay = (day: number) => {
    setDraft((prev) => {
      const days = prev.days.includes(day) ? prev.days.filter((d) => d !== day) : [...prev.days, day]
      return days.length > 0 ? { ...prev, days } : prev
    })
  }

  const effInterval = Math.max(1, Math.min(maxDraftInterval(draft), Math.round(draft.interval) || 1))
  const canComplete = completionAllowed(draft)
  const effAnchor = draftAnchor(draft)
  const due = dueLocalDateOf(dueDate)
  const next = draftNextDays(draft, dueDate)
  const dayText = (day: LocalDate) => {
    const [year, month, date] = day.split('-').map(Number)
    const at = new Date(year, month - 1, date)
    return formatWeekdayDate(at, new Date(), dateFormat)
  }
  const workingWeek = isWorkingWeek(draft.days)

  const units: { key: RecurrenceUnit; label: string }[] = [
    { key: 'days', label: t('task.recurrence.unitDay', { count: effInterval }) },
    { key: 'weeks', label: t('task.recurrence.unitWeek', { count: effInterval }) },
    { key: 'months', label: t('task.recurrence.unitMonth', { count: effInterval }) },
    { key: 'years', label: t('task.recurrence.unitYear', { count: effInterval }) },
  ]

  return (
    <Popover
      anchorRef={anchorRef}
      onClose={onClose}
      placement="right-start"
      label={t('task.recurrence.title')}
      className={view === 'quick' ? 'w-72 p-1.5' : 'w-80 p-3.5'}
    >
      {view === 'quick' ? (
        <div>
          <div className="flex items-center justify-between gap-2 px-2.5 pb-1 pt-1.5">
            <span className="text-caption uppercase tracking-wider text-text-secondary">
              {t('task.recurrence.title')}
            </span>
            {hasRecurrence && (
              <span className="truncate text-caption text-accent-blue">{chipLabel}</span>
            )}
          </div>

          <div role="listbox" aria-label={t('task.recurrence.title')} className="flex flex-col gap-0.5 py-1">
            {QUICK_PRESETS.map((key, index) => {
              const selected = activePreset === key
              const isTabStop = selected || (activePreset !== 'custom' && !(QUICK_PRESETS as readonly string[]).includes(activePreset) && index === 0) || (activePreset === 'custom' && index === 0)
              return (
                <button
                  key={key}
                  type="button"
                  role="option"
                  tabIndex={isTabStop ? 0 : -1}
                  aria-selected={selected}
                  onClick={() => applyPreset(key)}
                  className={cn(
                    'flex w-full items-center justify-between gap-2 rounded-control px-2.5 py-2 text-left text-meta transition-colors duration-fade-fast',
                    selected
                      ? 'bg-bg-selected text-accent-blue'
                      : 'text-text hover:bg-bg-hover',
                  )}
                >
                  <span className="flex items-center gap-2">
                    <span className="flex w-4 items-center justify-center text-accent-blue" aria-hidden="true">
                      {selected && <Check className="h-3.5 w-3.5" />}
                    </span>
                    <span>{t(PRESET_LABELS[key])}</span>
                  </span>
                  <span
                    className={cn(
                      'text-caption',
                      selected ? 'text-accent-blue' : 'text-text-secondary',
                    )}
                  >
                    {hints[key]}
                  </span>
                </button>
              )
            })}
          </div>

          <div className="my-1 border-t border-border" />

          <button
            ref={customButtonRef}
            type="button"
            onClick={openCustom}
            className={cn(
              'flex w-full items-center justify-between gap-2 rounded-control px-2.5 py-2 text-left text-meta transition-colors duration-fade-fast',
              activePreset === 'custom'
                ? 'bg-bg-selected text-accent-blue'
                : 'text-text hover:bg-bg-hover',
            )}
          >
            <span className="flex items-center gap-2">
              <span
                className={cn(
                  'flex w-4 items-center justify-center',
                  activePreset === 'custom' ? 'text-accent-blue' : 'text-text-secondary',
                )}
                aria-hidden="true"
              >
                {activePreset === 'custom' ? (
                  <Check className="h-3.5 w-3.5" />
                ) : (
                  <SlidersHorizontal className="h-3.5 w-3.5" />
                )}
              </span>
              <span>{t('task.recurrence.custom')}</span>
            </span>
            <span
              className={cn(
                'flex min-w-0 items-center gap-1 text-caption',
                activePreset === 'custom' ? 'text-accent-blue' : 'text-text-secondary',
              )}
            >
              <span className="truncate">
                {activePreset === 'custom'
                  ? chipLabel
                  : proAvailable
                    ? t('task.recurrence.hintCustom')
                    : t('task.recurrence.hintCustomBasic')}
              </span>
              <ChevronRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            </span>
          </button>

          {hasRecurrence && (
            <>
              <div className="my-1 border-t border-border" />
              <button
                type="button"
                onClick={clearRecurrence}
                className="flex w-full items-center gap-2 rounded-control px-2.5 py-2 text-left text-meta text-danger transition-colors duration-fade-fast hover:bg-danger/10"
              >
                <span className="flex w-4 items-center justify-center" aria-hidden="true">
                  <Ban className="h-3.5 w-3.5" />
                </span>
                <span>{t('task.recurrence.dontRepeat')}</span>
              </button>
            </>
          )}
        </div>
      ) : (
        <div className="space-y-3.5" data-recurrence-custom>
          {/* Header */}
          <div className="flex items-center justify-between">
            <button
              ref={customBackRef}
              type="button"
              onClick={() => setView('quick')}
              className="-ml-1.5 inline-flex items-center gap-1 rounded-control px-1.5 py-1 text-meta text-text-secondary transition-colors duration-fade-fast hover:bg-bg-hover hover:text-text"
            >
              <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t('task.recurrence.presets')}</span>
            </button>
            <span className="text-section text-text">{t('task.recurrence.customTitle')}</span>
            <span className="w-14" aria-hidden="true" />
          </div>

          {/* Live plain-English summary banner */}
          <div
            className="flex min-h-[42px] flex-col justify-center rounded-control bg-bg-selected px-3 py-2 text-meta text-accent-blue"
            data-recurrence-summary
          >
            <div>{formatDraftSummary(draft, dueDate, proAvailable, t, locale)}</div>
            {next.length > 0 && (
              <div className="mt-0.5 text-caption" data-recurrence-next>
                {t('task.recurrence.next', { dates: next.map(dayText).join(' · ') })}
              </div>
            )}
            {next.length > 0 && next[0] !== due && (
              <div className="mt-0.5 text-caption" data-recurrence-moves>
                {t(due ? 'task.recurrence.dueMoves' : 'task.recurrence.dueBecomes', { date: dayText(next[0]) })}
              </div>
            )}
            {!due && next.length === 0 && effAnchor === 'due' && (
              <div className="mt-0.5 text-caption">{t('task.recurrence.noDueDateHint')}</div>
            )}
          </div>

          {/* 1. Frequency row */}
          <div className="space-y-1.5">
            <span className="block text-caption uppercase tracking-wider text-text-secondary">
              {t('task.recurrence.repeatEvery')}
            </span>
            <div className="flex items-center gap-2">
              <div className="inline-flex w-[86px] shrink-0 items-center justify-between overflow-hidden rounded-control border border-border bg-bg-page">
                <button
                  type="button"
                  aria-label={t('task.recurrence.decreaseInterval')}
                  onClick={() => stepInterval(-1)}
                  className="px-2 py-1.5 text-text transition-colors duration-fade-fast hover:bg-bg-hover"
                >
                  <Minus className="h-3 w-3" aria-hidden="true" />
                </button>
                <input
                  type="number"
                  aria-label={t('task.recurrence.intervalCount')}
                  min={1}
                  max={maxDraftInterval(draft)}
                  value={intervalText}
                  onChange={(e) => {
                    const raw = e.target.value
                    setIntervalText(raw)
                    if (raw.trim() === '') return
                    const parsed = Number(raw)
                    if (Number.isFinite(parsed) && parsed >= 1) {
                      updateDraft({ interval: Math.max(1, Math.min(maxDraftInterval(draft), Math.round(parsed))) })
                    }
                  }}
                  onBlur={() => {
                    const max = maxDraftInterval(draft)
                    const parsed = Number(intervalText)
                    const clamped = Number.isFinite(parsed) && parsed >= 1 ? Math.min(max, Math.round(parsed)) : 1
                    updateDraft({ interval: clamped })
                    setIntervalText(String(clamped))
                  }}
                  className="w-8 bg-transparent py-1 text-center text-meta text-text outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                />
                <button
                  type="button"
                  aria-label={t('task.recurrence.increaseInterval')}
                  onClick={() => stepInterval(1)}
                  className="px-2 py-1.5 text-text transition-colors duration-fade-fast hover:bg-bg-hover"
                >
                  <Plus className="h-3 w-3" aria-hidden="true" />
                </button>
              </div>

              <div
                role="radiogroup"
                aria-label={t('task.recurrence.unit')}
                className="grid flex-1 grid-cols-4 rounded-control border border-border bg-bg-hover p-0.5"
              >
                {units.map((u) => {
                  const active = draft.unit === u.key
                  return (
                    <button
                      key={u.key}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => updateDraft({ unit: u.key })}
                      className={cn(
                        'rounded-control py-1 text-caption transition-colors duration-fade-fast',
                        active
                          ? 'bg-bg-card text-accent-blue shadow-sm'
                          : 'text-text-secondary hover:text-text',
                      )}
                    >
                      {u.label}
                    </button>
                  )
                })}
              </div>
            </div>
          </div>

          {/* 2. The set days of a week or a month */}
          {draft.unit === 'weeks' && (
            <div className="space-y-2 border-t border-border pt-2.5" data-recurrence-days>
              <div className="flex items-center justify-between">
                <span className="text-caption uppercase tracking-wider text-text-secondary">{t('task.recurrence.on')}</span>
                <ChoiceButton
                  picked={workingWeek}
                  label={t('task.recurrence.weekdays')}
                  onClick={() => updateDraft({ days: [1, 2, 3, 4, 5] })}
                  className="rounded-full px-2.5 py-0.5 text-caption"
                />
              </div>
              <div
                role="group"
                aria-label={t('task.recurrence.on')}
                className={cn('grid grid-cols-7 gap-1 transition-opacity duration-fade-fast', effAnchor === 'completion' && 'opacity-40')}
              >
                {weekdays.map((day) => (
                  <DayButton
                    key={day}
                    picked={draft.days.includes(day)}
                    label={weekdayName(day, locale, 'short').slice(0, 2)}
                    name={weekdayName(day, locale)}
                    onClick={() => toggleDay(day)}
                    className="h-7"
                  />
                ))}
              </div>
            </div>
          )}

          {draft.unit === 'months' && (
            <div className="space-y-2 border-t border-border pt-2.5" data-recurrence-month>
              <div className="flex items-center gap-3">
                <span className="text-caption uppercase tracking-wider text-text-secondary">{t('task.recurrence.on')}</span>
                <div
                  role="radiogroup"
                  aria-label={t('task.recurrence.monthDay')}
                  className="grid flex-1 grid-cols-3 rounded-control border border-border bg-bg-hover p-0.5"
                >
                  {MONTH_KINDS.map(({ key, label }) => {
                    const active = draft.monthKind === key
                    return (
                      <button
                        key={key}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        onClick={() => updateDraft({ monthKind: key })}
                        className={cn(
                          'whitespace-nowrap rounded-control py-1 text-caption transition-colors duration-fade-fast',
                          active ? 'bg-bg-card text-accent-blue shadow-sm' : 'text-text-secondary hover:text-text',
                        )}
                      >
                        {t(label)}
                      </button>
                    )
                  })}
                </div>
              </div>

              {draft.monthKind === 'date' && (
                <>
                  <div role="group" aria-label={t('task.recurrence.monthDay')} className="grid grid-cols-7 gap-1">
                    {Array.from({ length: 31 }, (_, n) => n + 1).map((date) => (
                      <DayButton key={date} picked={draft.monthDate === date} label={String(date)} onClick={() => updateDraft({ monthDate: date })} className="h-[26px]" />
                    ))}
                    <DayButton picked={draft.monthDate === -1} label={t('task.recurrence.lastDay')} onClick={() => updateDraft({ monthDate: -1 })} className="col-span-4 h-[26px]" />
                  </div>
                  {draft.monthDate > 28 && (
                    <p className="text-caption text-text-secondary">{t('task.recurrence.shorterMonth')}</p>
                  )}
                </>
              )}

              {draft.monthKind === 'weekday' && (
                <>
                  <div className="grid grid-cols-5 gap-1">
                    {WEEKS_OF_MONTH.map(({ key, label }) => (
                      <ChoiceButton key={key} picked={draft.monthWeek === key} label={t(label)} onClick={() => updateDraft({ monthWeek: key })} className="h-7" />
                    ))}
                  </div>
                  <div className="grid grid-cols-7 gap-1">
                    {weekdays.map((day) => (
                      <DayButton
                        key={day}
                        picked={draft.monthWeekday === day}
                        label={weekdayName(day, locale, 'short').slice(0, 2)}
                        name={weekdayName(day, locale)}
                        onClick={() => updateDraft({ monthWeekday: day })}
                        className="h-7"
                      />
                    ))}
                  </div>
                </>
              )}

              {draft.monthKind === 'working' && (
                <>
                  <div className="grid grid-cols-2 gap-1.5">
                    {WORKING_DAYS_OF_MONTH.map(({ key, label }) => (
                      <ChoiceButton key={key} picked={draft.monthWorking === key} label={t(label)} onClick={() => updateDraft({ monthWorking: key })} className="h-8" />
                    ))}
                  </div>
                  <p className="text-caption text-text-secondary">{t('task.recurrence.workingDayNote')}</p>
                </>
              )}
            </div>
          )}

          {/* 3. Repeat from: Completion waits in place while there are set days */}
          <div className="space-y-2 border-t border-border pt-2.5">
            <span className="block text-caption uppercase tracking-wider text-text-secondary">
              {t('task.recurrence.repeatFrom')}
            </span>
            <div role="radiogroup" aria-label={t('task.recurrence.repeatFrom')} className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                role="radio"
                aria-checked={effAnchor === 'due'}
                onClick={() => updateDraft({ anchor: 'due' })}
                className={cn(
                  'rounded-control border p-2 text-left transition-colors duration-fade-fast',
                  effAnchor === 'due'
                    ? 'border-accent-blue bg-bg-selected'
                    : 'border-border bg-bg-page hover:bg-bg-hover',
                )}
              >
                <div className={cn('text-meta', effAnchor === 'due' ? 'text-accent-blue' : 'text-text')}>
                  {t('task.recurrence.dueDate')}
                </div>
                <div className="mt-0.5 text-caption text-text-secondary">
                  {t('task.recurrence.fixedSchedule')}
                </div>
              </button>

              <button
                type="button"
                role="radio"
                disabled={!canComplete}
                aria-checked={effAnchor === 'completion'}
                onClick={() => updateDraft({ anchor: 'completion' })}
                className={cn(
                  'rounded-control border p-2 text-left transition-colors duration-fade-fast',
                  effAnchor === 'completion'
                    ? 'border-accent-blue bg-bg-selected'
                    : 'border-border bg-bg-page hover:bg-bg-hover',
                  !canComplete && 'cursor-not-allowed opacity-40 hover:bg-bg-page',
                )}
              >
                <div className={cn('text-meta', effAnchor === 'completion' ? 'text-accent-blue' : 'text-text')}>
                  {t('task.recurrence.completion')}
                </div>
                <div className="mt-0.5 text-caption text-text-secondary">
                  {canComplete ? t('task.recurrence.afterFinish') : t('task.recurrence.notWithSetDays')}
                </div>
              </button>
            </div>

            {proAvailable && (
              <label
                data-pro-repeat-catch-up
                className={cn(
                  'flex items-start gap-2 pt-0.5 select-none transition-opacity duration-fade-fast',
                  effAnchor === 'completion' ? 'cursor-not-allowed opacity-40' : 'cursor-pointer',
                )}
              >
                <Checkbox
                  disabled={effAnchor === 'completion'}
                  checked={effAnchor === 'due' && draft.catchUp}
                  onChange={(e) => updateDraft({ catchUp: e.target.checked })}
                  className="mt-0.5"
                />
                <span>
                  <span className="block text-meta text-text">{t('pro.repeat.skipMissed')}</span>
                  <span className="block text-caption text-text-secondary">
                    {effAnchor === 'completion'
                      ? t('pro.repeat.skipMissedCompletionHint')
                      : t('pro.repeat.skipMissedHint')}
                  </span>
                </span>
              </label>
            )}
          </div>

          {/* 4. Pro Ends */}
          {proAvailable && (
            <div className="space-y-2 border-t border-border pt-2.5" data-pro-repeat-rule>
              <div className="flex items-center justify-between">
                <span className="text-caption uppercase tracking-wider text-text-secondary">
                  {t('pro.repeat.ends')}
                </span>
                <span className="rounded-chip bg-bg-hover px-1.5 py-0.5 text-caption text-text-secondary">
                  {t('pro.repeat.badge')}
                </span>
              </div>

              <div
                role="radiogroup"
                aria-label={t('pro.repeat.ends')}
                className="grid grid-cols-3 rounded-control border border-border bg-bg-hover p-0.5"
              >
                {END_CHOICES.map(({ key, label }) => {
                  const active = draft.ends === key
                  return (
                    <button
                      key={key}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => updateDraft({ ends: key })}
                      className={cn(
                        'rounded-control py-1 text-caption transition-colors duration-fade-fast',
                        active
                          ? 'bg-bg-card text-accent-blue shadow-sm'
                          : 'text-text-secondary hover:text-text',
                      )}
                    >
                      {t(label)}
                    </button>
                  )
                })}
              </div>

              {draft.ends === 'until' && (
                <div className="flex items-center justify-between gap-2 pt-0.5">
                  <span className="text-meta text-text-secondary">{t('pro.repeat.lastDay')}</span>
                  <input
                    type="date"
                    aria-label={t('pro.repeat.lastDay')}
                    value={draft.until}
                    onChange={(e) => e.target.value && updateDraft({ until: e.target.value })}
                    className="rounded-control border border-border bg-bg-page px-2 py-1 text-meta text-text"
                  />
                </div>
              )}

              {draft.ends === 'count' && (
                <div className="flex items-center justify-between gap-2 pt-0.5">
                  <div className="inline-flex items-center overflow-hidden rounded-control border border-border bg-bg-page">
                    <button
                      type="button"
                      aria-label={t('pro.repeat.decreaseCount')}
                      onClick={() => stepCount(-1)}
                      className="px-2 py-1 text-text transition-colors duration-fade-fast hover:bg-bg-hover"
                    >
                      <Minus className="h-3 w-3" aria-hidden="true" />
                    </button>
                    <input
                      type="number"
                      aria-label={t('pro.repeat.timesLeft')}
                      min={1}
                      max={999}
                      value={countText}
                      onChange={(e) => {
                        const raw = e.target.value
                        setCountText(raw)
                        if (raw.trim() === '') return
                        const parsed = Number(raw)
                        if (Number.isFinite(parsed) && parsed >= 1) {
                          updateDraft({ count: Math.max(1, Math.min(999, Math.floor(parsed))) })
                        }
                      }}
                      onBlur={() => {
                        const parsed = Number(countText)
                        const clamped = Number.isFinite(parsed) && parsed >= 1 ? Math.min(999, Math.floor(parsed)) : 1
                        updateDraft({ count: clamped })
                        setCountText(String(clamped))
                      }}
                      className="w-10 bg-transparent py-1 text-center text-meta text-text outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                    />
                    <button
                      type="button"
                      aria-label={t('pro.repeat.increaseCount')}
                      onClick={() => stepCount(1)}
                      className="px-2 py-1 text-text transition-colors duration-fade-fast hover:bg-bg-hover"
                    >
                      <Plus className="h-3 w-3" aria-hidden="true" />
                    </button>
                  </div>
                  <span className="text-caption text-text-secondary">
                    {t('pro.repeat.timesIncludingThis')}
                  </span>
                </div>
              )}
            </div>
          )}

          {/* Footer actions */}
          <div className="flex items-center justify-between gap-2 border-t border-border pt-2.5">
            {hasRecurrence ? (
              <button
                type="button"
                onClick={clearRecurrence}
                className="rounded-control px-2 py-1.5 text-meta text-danger transition-colors duration-fade-fast hover:bg-danger/10"
              >
                {t('common.remove')}
              </button>
            ) : (
              <span />
            )}
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setView('quick')}
                className="rounded-control px-3 py-1.5 text-meta text-text-secondary transition-colors duration-fade-fast hover:bg-bg-hover hover:text-text"
              >
                {t('common.cancel')}
              </button>
              <button
                type="button"
                onClick={saveCustom}
                className="rounded-control bg-accent-fill px-3.5 py-1.5 text-meta text-on-accent transition-opacity duration-fade-fast hover:opacity-90"
              >
                {t('task.recurrence.save')}
              </button>
            </div>
          </div>
        </div>
      )}
    </Popover>
  )
}
