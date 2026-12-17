import { useRef, useState, type RefObject } from 'react'
import { X, Repeat } from 'lucide-react'
import { NULL_DATE } from '@/lib/constants'
import { detectRecurrencePreset, formatRecurrenceChipLabel, type RecurrenceChange } from '@/lib/recurrence'
import { dueOfWhenValue, whenValueOfDue, type WhenValue } from '@/lib/when-logic'
import { useAvailability } from '@/hooks/use-availability'
import { useDateFormat } from '@/hooks/use-date-format'
import { useProPrefs } from '@/hooks/use-pro-prefs'
import { Button } from '../shared/Button'
import { Popover, type PopoverCloseReason } from '../overlay/Popover'
import { RecurrencePickerPopover } from './RecurrencePickerPopover'
import { WhenPanel } from './WhenPanel'
import { useTranslation } from 'react-i18next'
import type { RepeatPattern } from '../../../shared/repeat-pattern'

interface WhenPopoverProps {
  anchorRef: RefObject<HTMLElement | null>
  /** Where it opens relative to the anchor; a menu entry opens it beside the menu. */
  placement?: 'bottom-start' | 'right-start'
  currentDate: string
  /** The new due date: a date-only value (local 23:59:59), a day with a time, or NULL_DATE to clear. */
  onDateChange: (isoDate: string) => void
  onClose: (reason?: PopoverCloseReason) => void
  repeatAfter?: number
  repeatMode?: number
  /** The set days beside the repeat (cross-app semantics section 27), or null. */
  repeatPattern?: RepeatPattern | null
  onRecurrenceChange?: (change: RecurrenceChange) => void
  /** The task id, forwarded to the nested repeat popover so Pro repeat rules stay available here too. */
  taskId?: number
  /**
   * Show "Clear date" even though no date is picked here. A bulk edit opens with no date (the tasks
   * have different ones) and must still be able to clear them all.
   */
  allowClear?: boolean
  /** The popover edits one existing task: offer Move by from `currentDate` (section 23.3). */
  offerMoveBy?: boolean
}

/**
 * The Schedule popover: the When panel with Repeat and Clear in the footer. A day or time picked in
 * the grid is applied at once and the popover stays open for the next pick; a quick choice or Enter
 * in the text field applies and closes. Clearing sends the null date.
 */
export function WhenPopover({
  anchorRef,
  placement = 'bottom-start',
  currentDate,
  onDateChange,
  onClose,
  repeatAfter = 0,
  repeatMode = 0,
  repeatPattern = null,
  onRecurrenceChange,
  taskId,
  allowClear = false,
  offerMoveBy = false,
}: WhenPopoverProps) {
  const { t, i18n } = useTranslation()
  const { on: availabilityOn } = useAvailability()
  const prefs = useProPrefs()
  const dateFormat = useDateFormat()
  const repeatButtonRef = useRef<HTMLButtonElement>(null)
  const [value, setValue] = useState<WhenValue>(() => whenValueOfDue(currentDate))
  const [showRecurrence, setShowRecurrence] = useState(false)

  const proAvailable = availabilityOn && taskId !== undefined && taskId > 0
  const repeatRule = proAvailable ? prefs.repeatRule(taskId) : null
  const hasRecurrence = detectRecurrencePreset(repeatAfter, repeatMode) !== 'none'
  const hasDate = value.date !== null
  const effectiveDueDate = dueOfWhenValue(value) ?? currentDate
  const repeatChipText = formatRecurrenceChipLabel(
    repeatAfter,
    repeatMode,
    repeatRule,
    proAvailable,
    t,
    dateFormat.locale || i18n.language || 'en-US',
    undefined,
    repeatPattern,
  )

  const change = (next: WhenValue, { commit }: { commit: boolean }) => {
    setValue(next)
    const due = dueOfWhenValue(next)
    if (due) onDateChange(due)
    if (commit) onClose()
  }

  const clear = () => {
    onDateChange(NULL_DATE)
    onClose()
  }

  return (
    <Popover anchorRef={anchorRef} onClose={onClose} placement={placement} label={t('when.schedule')} className="w-72 p-3">
      <WhenPanel value={value} onChange={change} moveFrom={offerMoveBy ? currentDate : null} />

      {(hasDate || allowClear || onRecurrenceChange) && (
        <div className="relative mt-2 flex items-center justify-between gap-1 border-t border-[var(--border-color)] pt-2">
          {onRecurrenceChange ? (
            <Button
              ref={repeatButtonRef}
              variant="quiet"
              aria-haspopup="dialog"
              aria-expanded={showRecurrence}
              onClick={() => setShowRecurrence(!showRecurrence)}
              className="px-2"
            >
              <Repeat className="h-3.5 w-3.5" />
              <span>{t('when.repeat')}</span>
              {hasRecurrence && (
                <span className="max-w-[9rem] truncate text-caption text-accent-blue">{repeatChipText}</span>
              )}
            </Button>
          ) : (
            <span />
          )}
          {(hasDate || allowClear) && (
            <Button variant="quiet" danger onClick={clear} className="px-2">
              <X className="h-3.5 w-3.5" />
              {t('when.clearDate')}
            </Button>
          )}

          {/* Rendered inside this popover, so the browser treats it as nested: Escape and a press
              outside close the repeat panel first, a press inside the date panel keeps this one. */}
          {showRecurrence && onRecurrenceChange && (
            <RecurrencePickerPopover
              anchorRef={repeatButtonRef}
              repeatAfter={repeatAfter}
              repeatMode={repeatMode}
              pattern={repeatPattern}
              onRecurrenceChange={(change) => {
                // Set days can move the due date; the calendar above follows.
                if (change.due_date) setValue(whenValueOfDue(change.due_date))
                onRecurrenceChange(change)
              }}
              onClose={() => setShowRecurrence(false)}
              dueDate={effectiveDueDate}
              taskId={taskId}
            />
          )}
        </div>
      )}
    </Popover>
  )
}
