import { useState, type RefObject } from 'react'
import { useTranslation } from 'react-i18next'
import { Ban, Check, ChevronLeft, ChevronRight, Minus, Plus, SlidersHorizontal } from 'lucide-react'
import { cn } from '@/lib/cn'
import {
  detectPickerPreset,
  detectRecurrencePreset,
  draftFromRecurrence,
  dueLocalDateOf,
  formatDraftSummary,
  formatPresetHints,
  formatRecurrenceChipLabel,
  getPresetValues,
  recurrenceFromDraft,
  type RecurrenceDraft,
  type RecurrenceEndKind,
  type RecurrenceUnit,
} from '@/lib/recurrence'
import { useAvailability } from '@/hooks/use-availability'
import { useDateFormat } from '@/hooks/use-date-format'
import { useProPrefs } from '@/hooks/use-pro-prefs'
import { Checkbox } from '../shared/Checkbox'
import { Popover, type PopoverCloseReason } from '../overlay/Popover'
import type { TranslationKey } from '../../../shared/i18n'

interface RecurrencePickerPopoverProps {
  anchorRef: RefObject<HTMLElement | null>
  repeatAfter: number
  repeatMode: number
  onRecurrenceChange: (repeatAfter: number, repeatMode: number) => void
  onClose: (reason?: PopoverCloseReason) => void
  /** Task's current due date, for contextual preset hints and summary. */
  dueDate?: string | null
  /** The task, for Pro's repeat rule (ends and skip missed dates); without one Pro rules are omitted. */
  taskId?: number
}

type PresetKey = 'daily' | 'weekly' | 'monthly' | 'yearly'

const PRESETS: { key: PresetKey; label: TranslationKey }[] = [
  { key: 'daily', label: 'task.recurrence.daily' },
  { key: 'weekly', label: 'task.recurrence.weekly' },
  { key: 'monthly', label: 'task.recurrence.monthly' },
  { key: 'yearly', label: 'task.recurrence.yearly' },
]

const END_CHOICES: { key: RecurrenceEndKind; label: TranslationKey }[] = [
  { key: 'never', label: 'pro.repeat.never' },
  { key: 'until', label: 'pro.repeat.onDate' },
  { key: 'count', label: 'pro.repeat.after' },
]

export function RecurrencePickerPopover({
  anchorRef,
  repeatAfter,
  repeatMode,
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
  const activePreset = detectPickerPreset(repeatAfter, repeatMode, currentRule, proAvailable)

  const [view, setView] = useState<'quick' | 'custom'>('quick')
  const [draft, setDraft] = useState<RecurrenceDraft>(() =>
    draftFromRecurrence(repeatAfter, repeatMode, currentRule),
  )

  const hints = formatPresetHints(dueDate, t, locale)
  const chipLabel = formatRecurrenceChipLabel(repeatAfter, repeatMode, currentRule, proAvailable, t, locale)

  const openCustom = () => {
    setDraft(draftFromRecurrence(repeatAfter, repeatMode, currentRule))
    setView('custom')
  }

  const applyPreset = (preset: PresetKey) => {
    const values = getPresetValues(preset)
    onRecurrenceChange(values.repeat_after, values.repeat_mode)
    onClose()
  }

  const clearRecurrence = () => {
    onRecurrenceChange(0, 0)
    if (proAvailable && currentRule) {
      void prefs.setRepeatRule(taskId, null)
    }
    onClose()
  }

  const saveCustom = () => {
    const result = recurrenceFromDraft(draft, proAvailable, currentRule)
    onRecurrenceChange(result.repeat_after, result.repeat_mode)
    if (proAvailable) {
      void prefs.setRepeatRule(taskId, result.rule)
    }
    onClose()
  }

  const updateDraft = (patch: Partial<RecurrenceDraft>) => {
    setDraft((prev) => ({ ...prev, ...patch }))
  }

  const stepInterval = (delta: number) => {
    setDraft((prev) => ({
      ...prev,
      interval: Math.max(1, Math.min(365, Math.round(prev.interval) + delta)),
    }))
  }

  const stepCount = (delta: number) => {
    setDraft((prev) => ({
      ...prev,
      count: Math.max(1, Math.min(999, Math.round(prev.count) + delta)),
    }))
  }

  const isMonthly = draft.unit === 'months'
  const effInterval = isMonthly ? 1 : Math.max(1, Math.min(365, Math.round(draft.interval) || 1))
  const effAnchor = isMonthly ? 'due' : draft.anchor
  const hasDueDate = dueLocalDateOf(dueDate) !== null

  const units: { key: RecurrenceUnit; label: string }[] = [
    { key: 'days', label: t('task.recurrence.unitDay', { count: effInterval }) },
    { key: 'weeks', label: t('task.recurrence.unitWeek', { count: effInterval }) },
    { key: 'months', label: t('task.recurrence.unitMonth') },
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
            {PRESETS.map(({ key, label }) => {
              const selected = activePreset === key
              return (
                <button
                  key={key}
                  type="button"
                  role="option"
                  tabIndex={-1}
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
                    <span>{t(label)}</span>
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
                    ? t('task.recurrence.customHint')
                    : t('task.recurrence.customHintBasic')}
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
            {!hasDueDate && effAnchor === 'due' && (
              <div className="mt-0.5 text-caption opacity-90">{t('task.recurrence.noDueDateHint')}</div>
            )}
          </div>

          {/* 1. Frequency row (zero-jump: fixed-width stepper disables in place on Month) */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-caption uppercase tracking-wider text-text-secondary">
                {t('task.recurrence.repeatEvery')}
              </span>
              <span className="text-caption text-text-secondary">
                {isMonthly ? t('task.recurrence.fixedMonthly') : ''}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <div
                aria-disabled={isMonthly}
                className={cn(
                  'inline-flex w-[86px] shrink-0 items-center justify-between overflow-hidden rounded-control border border-border bg-bg-page transition-opacity duration-fade-fast',
                  isMonthly && 'pointer-events-none opacity-40',
                )}
              >
                <button
                  type="button"
                  disabled={isMonthly}
                  aria-label={t('task.recurrence.decreaseInterval')}
                  onClick={() => stepInterval(-1)}
                  className="px-2 py-1.5 text-text transition-colors duration-fade-fast hover:bg-bg-hover"
                >
                  <Minus className="h-3 w-3" aria-hidden="true" />
                </button>
                <input
                  type="number"
                  disabled={isMonthly}
                  aria-label={t('task.recurrence.intervalCount')}
                  min={1}
                  max={365}
                  value={effInterval}
                  onChange={(e) => {
                    const parsed = Number(e.target.value)
                    if (!Number.isNaN(parsed)) updateDraft({ interval: Math.max(1, Math.min(365, Math.round(parsed))) })
                  }}
                  className="w-8 bg-transparent py-1 text-center text-meta text-text outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                />
                <button
                  type="button"
                  disabled={isMonthly}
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

          {/* 2. Repeat from (zero-jump: Completion disables in place on Month) */}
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
                  {isMonthly ? t('task.recurrence.sameCalendarDay') : t('task.recurrence.fixedSchedule')}
                </div>
              </button>

              <button
                type="button"
                role="radio"
                disabled={isMonthly}
                aria-checked={effAnchor === 'completion'}
                onClick={() => !isMonthly && updateDraft({ anchor: 'completion' })}
                className={cn(
                  'rounded-control border p-2 text-left transition-colors duration-fade-fast',
                  effAnchor === 'completion'
                    ? 'border-accent-blue bg-bg-selected'
                    : 'border-border bg-bg-page hover:bg-bg-hover',
                  isMonthly && 'cursor-not-allowed opacity-40 hover:bg-bg-page',
                )}
              >
                <div className={cn('text-meta', effAnchor === 'completion' ? 'text-accent-blue' : 'text-text')}>
                  {t('task.recurrence.completion')}
                </div>
                <div className="mt-0.5 text-caption text-text-secondary">
                  {isMonthly ? t('task.recurrence.notForMonthly') : t('task.recurrence.afterFinish')}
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

          {/* 3. Pro Ends */}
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
                      value={draft.count}
                      onChange={(e) => {
                        const parsed = Number(e.target.value)
                        if (!Number.isNaN(parsed)) updateDraft({ count: Math.max(1, Math.min(999, Math.floor(parsed))) })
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
                {t('task.recurrence.remove')}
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
                {t('task.recurrence.cancel')}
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
