import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Plus, Trash2 } from 'lucide-react'
import { Dialog } from '@/components/overlay/Dialog'
import { Button } from '@/components/shared/Button'
import { confirmDelete } from '@/lib/confirm-bridge'
import { newLedgerId } from '@/hooks/use-pro-ledger'
import { defaultNewStandard } from '@/hooks/use-standard-work'
import { useLeadershipMeetings } from '@/hooks/use-leadership-meetings'
import type { LocalDate } from '../../../shared/due-dates'
import type {
  StandardWorkCadence,
  StandardWorkMonthRule,
  StandardWorkStep,
  StandardWorkValue,
} from '../../../shared/pro/ledger'
import type { StandardWorkItem } from '../../../shared/pro/standard-work'
import { cadenceOf, monthRuleOf } from '../../../shared/pro/standard-work'

const FIELD = 'w-full rounded-control border border-border bg-bg-page px-2.5 py-1.5 text-meta text-text focus:border-accent-blue focus:outline-none'

export interface StandardWorkEditorDialogProps {
  standard?: StandardWorkItem | null
  defaultCadence: StandardWorkCadence
  today: LocalDate
  onSave: (id: string | null, value: StandardWorkValue) => Promise<string | null>
  onDelete?: (id: string) => Promise<boolean>
  onClose: () => void
}

/** Create or edit a Standard Work item and its written best-known method steps. */
export function StandardWorkEditorDialog({
  standard,
  defaultCadence,
  today,
  onSave,
  onDelete,
  onClose,
}: StandardWorkEditorDialogProps) {
  const { t } = useTranslation()
  const { meetings } = useLeadershipMeetings()
  const base = standard?.value ?? defaultNewStandard(defaultCadence, today)
  const [title, setTitle] = useState(base.title)
  const [cadence, setCadence] = useState<StandardWorkCadence>(cadenceOf(base.cadence))
  const [weekday, setWeekday] = useState<string>(base.weekday ? String(base.weekday) : '')
  const [monthRule, setMonthRule] = useState<StandardWorkMonthRule>(monthRuleOf(base.month_rule))
  const [monthDay, setMonthDay] = useState<string>(String(base.month_day ?? 1))
  const [time, setTime] = useState(base.time ?? '')
  const [duration, setDuration] = useState(base.duration ? String(base.duration) : '')
  const [reference, setReference] = useState(base.reference ?? '')
  const [linkedMeeting, setLinkedMeeting] = useState(base.linked_meeting ?? '')
  const [steps, setSteps] = useState<StandardWorkStep[]>(base.steps ?? [])
  const [newStep, setNewStep] = useState('')
  const [saving, setSaving] = useState(false)

  const addStep = () => {
    const trimmed = newStep.trim()
    if (!trimmed) return
    setSteps((prev) => [...prev, { id: newLedgerId(), text: trimmed }])
    setNewStep('')
  }

  const submit = async () => {
    const trimmed = title.trim()
    if (!trimmed) return
    setSaving(true)
    const parsedDuration = Number(duration)
    const parsedDay = Number(monthDay)
    const next: StandardWorkValue = {
      ...base,
      title: trimmed,
      cadence,
      weekday: cadence === 'weekly' && weekday ? Number(weekday) : null,
      month_rule: cadence === 'monthly' ? monthRule : null,
      month_day: cadence === 'monthly' && monthRule === 'day' && Number.isFinite(parsedDay) ? Math.max(1, Math.min(31, parsedDay)) : null,
      time: time.trim() || null,
      duration: Number.isFinite(parsedDuration) && parsedDuration > 0 ? Math.round(parsedDuration) : null,
      reference: reference.trim() || null,
      linked_meeting: linkedMeeting || null,
      steps: steps.filter((s) => s.text.trim()),
    }
    const id = await onSave(standard?.id ?? null, next)
    setSaving(false)
    if (id) onClose()
  }

  const remove = async () => {
    if (!standard || !onDelete) return
    const confirmed = await confirmDelete(t('pro.standardWork.dialog.confirmDelete', { title: standard.value.title }), { force: true })
    if (!confirmed) return
    setSaving(true)
    const ok = await onDelete(standard.id)
    setSaving(false)
    if (ok) onClose()
  }

  return (
    <Dialog
      open
      label={standard ? t('pro.standardWork.dialog.edit') : t('pro.standardWork.dialog.new')}
      onClose={onClose}
      className="w-[500px] max-w-[92vw] p-5"
    >
      <h2 className="mb-4 text-card-title text-text">
        {standard ? t('pro.standardWork.dialog.edit') : t('pro.standardWork.dialog.new')}
      </h2>
      <div className="max-h-[70vh] space-y-3 overflow-y-auto pr-1">
        <label className="block">
          <span className="mb-1 block text-group text-text-secondary">{t('pro.standardWork.dialog.title')}</span>
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={t('pro.standardWork.dialog.titlePlaceholder')}
            autoFocus
            className={FIELD}
          />
        </label>

        <div className="grid grid-cols-2 gap-3">
          <label className="block">
            <span className="mb-1 block text-group text-text-secondary">{t('pro.standardWork.dialog.cadence')}</span>
            <select value={cadence} onChange={(e) => setCadence(e.target.value as StandardWorkCadence)} className={FIELD}>
              <option value="daily">{t('pro.standardWork.cadence.daily')}</option>
              <option value="weekly">{t('pro.standardWork.cadence.weekly')}</option>
              <option value="monthly">{t('pro.standardWork.cadence.monthly')}</option>
            </select>
          </label>

          {cadence === 'weekly' && (
            <label className="block">
              <span className="mb-1 block text-group text-text-secondary">{t('pro.standardWork.dialog.weekday')}</span>
              <select value={weekday} onChange={(e) => setWeekday(e.target.value)} className={FIELD}>
                <option value="">{t('pro.standardWork.dialog.anyWorkday')}</option>
                <option value="1">{t('pro.standardWork.weekdays.mon')}</option>
                <option value="2">{t('pro.standardWork.weekdays.tue')}</option>
                <option value="3">{t('pro.standardWork.weekdays.wed')}</option>
                <option value="4">{t('pro.standardWork.weekdays.thu')}</option>
                <option value="5">{t('pro.standardWork.weekdays.fri')}</option>
              </select>
            </label>
          )}

          {cadence === 'monthly' && (
            <label className="block">
              <span className="mb-1 block text-group text-text-secondary">{t('pro.standardWork.dialog.monthRule')}</span>
              <select value={monthRule} onChange={(e) => setMonthRule(e.target.value as StandardWorkMonthRule)} className={FIELD}>
                <option value="first_workday">{t('pro.standardWork.monthRule.firstWorkday')}</option>
                <option value="last_workday">{t('pro.standardWork.monthRule.lastWorkday')}</option>
                <option value="day">{t('pro.standardWork.monthRule.dayOfMonth')}</option>
              </select>
            </label>
          )}

          {cadence === 'daily' && (
            <label className="block">
              <span className="mb-1 block text-group text-text-secondary">{t('pro.standardWork.dialog.time')}</span>
              <input value={time} onChange={(e) => setTime(e.target.value)} placeholder="08:15" className={FIELD} />
            </label>
          )}
        </div>

        {cadence === 'monthly' && monthRule === 'day' && (
          <label className="block">
            <span className="mb-1 block text-group text-text-secondary">{t('pro.standardWork.dialog.monthDay')}</span>
            <input type="number" min={1} max={31} value={monthDay} onChange={(e) => setMonthDay(e.target.value)} className={FIELD} />
          </label>
        )}

        <div className="grid grid-cols-2 gap-3">
          <label className="block">
            <span className="mb-1 block text-group text-text-secondary">{t('pro.standardWork.dialog.duration')}</span>
            <input type="number" min={1} max={480} value={duration} onChange={(e) => setDuration(e.target.value)} placeholder="15" className={FIELD} />
          </label>
          <label className="block">
            <span className="mb-1 block text-group text-text-secondary">{t('pro.standardWork.dialog.reference')}</span>
            <input value={reference} onChange={(e) => setReference(e.target.value)} placeholder={t('pro.standardWork.dialog.referencePlaceholder')} className={FIELD} />
          </label>
        </div>

        {meetings.length > 0 && (
          <label className="block">
            <span className="mb-1 block text-group text-text-secondary">{t('pro.standardWork.dialog.linkedMeeting')}</span>
            <select value={linkedMeeting} onChange={(e) => setLinkedMeeting(e.target.value)} className={FIELD}>
              <option value="">{t('pro.standardWork.dialog.noMeeting')}</option>
              {meetings.map((m) => (
                <option key={m.id} value={m.id}>{m.value.name}</option>
              ))}
            </select>
          </label>
        )}

        <div>
          <span className="mb-1.5 block text-group text-text-secondary">{t('pro.standardWork.dialog.steps')}</span>
          <div className="space-y-1.5">
            {steps.map((step, index) => (
              <div key={step.id} className="flex items-center gap-2">
                <span className="w-5 text-caption tabular-nums text-text-secondary">{index + 1}.</span>
                <input
                  value={step.text}
                  onChange={(e) => setSteps((prev) => prev.map((s) => (s.id === step.id ? { ...s, text: e.target.value } : s)))}
                  className={FIELD}
                />
                <button
                  type="button"
                  aria-label={t('pro.standardWork.dialog.removeStep')}
                  onClick={() => setSteps((prev) => prev.filter((s) => s.id !== step.id))}
                  className="rounded-control p-1.5 text-text-secondary hover:bg-bg-hover hover:text-danger"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden />
                </button>
              </div>
            ))}
            <div className="flex items-center gap-2">
              <input
                value={newStep}
                onChange={(e) => setNewStep(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    addStep()
                  }
                }}
                placeholder={t('pro.standardWork.dialog.addStepPlaceholder')}
                className={FIELD}
              />
              <Button variant="secondary" onClick={addStep} disabled={!newStep.trim()}>
                <Plus className="h-3.5 w-3.5" aria-hidden />
              </Button>
            </div>
          </div>
        </div>
      </div>

      <div className="mt-5 flex items-center justify-between gap-2">
        {standard && onDelete ? (
          <Button variant="quiet" danger onClick={() => void remove()} disabled={saving}>
            {t('common.delete')}
          </Button>
        ) : <span />}
        <div className="flex items-center gap-2">
          <Button variant="quiet" onClick={onClose} disabled={saving}>{t('common.cancel')}</Button>
          <Button variant="primary" onClick={() => void submit()} disabled={saving || !title.trim()}>
            {t('pro.standardWork.dialog.save')}
          </Button>
        </div>
      </div>
    </Dialog>
  )
}

export interface FlagDeviationDialogProps {
  standard: StandardWorkItem
  onSubmit: (input: { text: string; pushToMeeting?: { meetingId: string; chapterId: string } | null }) => Promise<boolean>
  onClose: () => void
}

/** Log a Gemba deviation and optionally push it straight into a Leadership Meeting chapter. */
export function FlagDeviationDialog({ standard, onSubmit, onClose }: FlagDeviationDialogProps) {
  const { t } = useTranslation()
  const { meetings } = useLeadershipMeetings()
  const [text, setText] = useState('')
  const [target, setTarget] = useState('')
  const [saving, setSaving] = useState(false)

  const submit = async () => {
    const trimmed = text.trim()
    if (!trimmed) return
    setSaving(true)
    const pushToMeeting = target
      ? (() => {
          const [meetingId, chapterId] = target.split(':')
          return meetingId && chapterId ? { meetingId, chapterId } : null
        })()
      : null
    const ok = await onSubmit({ text: trimmed, pushToMeeting })
    setSaving(false)
    if (ok) onClose()
  }

  return (
    <Dialog open label={t('pro.standardWork.deviation.title')} onClose={onClose} className="w-[440px] max-w-[92vw] p-5">
      <h2 className="mb-1 text-card-title text-text">{t('pro.standardWork.deviation.title')}</h2>
      <p className="mb-4 text-meta text-text-secondary">
        {standard.value.title} · v{standard.value.version}
      </p>
      <div className="space-y-3">
        <label className="block">
          <span className="mb-1 block text-group text-text-secondary">{t('pro.standardWork.deviation.what')}</span>
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                void submit()
              }
            }}
            placeholder={t('pro.standardWork.deviation.placeholder')}
            autoFocus
            className={FIELD}
          />
        </label>
        {meetings.length > 0 && (
          <label className="block">
            <span className="mb-1 block text-group text-text-secondary">{t('pro.standardWork.deviation.pushToMeeting')}</span>
            <select value={target} onChange={(e) => setTarget(e.target.value)} className={FIELD}>
              <option value="">{t('pro.standardWork.deviation.keepOnly')}</option>
              {meetings.flatMap((m) =>
                (m.value.chapters ?? []).map((ch) => (
                  <option key={`${m.id}:${ch.id}`} value={`${m.id}:${ch.id}`}>
                    {m.value.name} → {ch.title}
                  </option>
                )),
              )}
            </select>
          </label>
        )}
      </div>
      <div className="mt-5 flex justify-end gap-2">
        <Button variant="quiet" onClick={onClose} disabled={saving}>{t('common.cancel')}</Button>
        <Button variant="primary" onClick={() => void submit()} disabled={saving || !text.trim()}>
          {t('pro.standardWork.deviation.submit')}
        </Button>
      </div>
    </Dialog>
  )
}

export interface UpdateStandardDialogProps {
  standard: StandardWorkItem
  onSubmit: (update: { steps: StandardWorkStep[]; changeNote: string }) => Promise<boolean>
  onClose: () => void
}

/** Update the living standard to the next version (PDCA: better way becomes today's standard). */
export function UpdateStandardDialog({ standard, onSubmit, onClose }: UpdateStandardDialogProps) {
  const { t } = useTranslation()
  const [steps, setSteps] = useState<StandardWorkStep[]>(standard.value.steps ?? [])
  const [newStep, setNewStep] = useState('')
  const [changeNote, setChangeNote] = useState('')
  const [saving, setSaving] = useState(false)
  const nextVersion = Math.max(1, standard.value.version) + 1

  const addStep = () => {
    const trimmed = newStep.trim()
    if (!trimmed) return
    setSteps((prev) => [...prev, { id: newLedgerId(), text: trimmed }])
    setNewStep('')
  }

  const submit = async () => {
    setSaving(true)
    const ok = await onSubmit({ steps: steps.filter((s) => s.text.trim()), changeNote })
    setSaving(false)
    if (ok) onClose()
  }

  return (
    <Dialog
      open
      label={t('pro.standardWork.bump.title', { version: nextVersion })}
      onClose={onClose}
      className="w-[480px] max-w-[92vw] p-5"
    >
      <h2 className="mb-1 text-card-title text-text">{t('pro.standardWork.bump.title', { version: nextVersion })}</h2>
      <p className="mb-4 text-meta text-text-secondary">{t('pro.standardWork.bump.note')}</p>
      <div className="max-h-[65vh] space-y-3 overflow-y-auto pr-1">
        <div className="space-y-1.5">
          {steps.map((step, index) => (
            <div key={step.id} className="flex items-center gap-2">
              <span className="w-5 text-caption tabular-nums text-text-secondary">{index + 1}.</span>
              <input
                value={step.text}
                onChange={(e) => setSteps((prev) => prev.map((s) => (s.id === step.id ? { ...s, text: e.target.value } : s)))}
                className={FIELD}
              />
              <button
                type="button"
                aria-label={t('pro.standardWork.dialog.removeStep')}
                onClick={() => setSteps((prev) => prev.filter((s) => s.id !== step.id))}
                className="rounded-control p-1.5 text-text-secondary hover:bg-bg-hover hover:text-danger"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden />
              </button>
            </div>
          ))}
          <div className="flex items-center gap-2">
            <input
              value={newStep}
              onChange={(e) => setNewStep(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  addStep()
                }
              }}
              placeholder={t('pro.standardWork.dialog.addStepPlaceholder')}
              className={FIELD}
            />
            <Button variant="secondary" onClick={addStep} disabled={!newStep.trim()}>
              <Plus className="h-3.5 w-3.5" aria-hidden />
            </Button>
          </div>
        </div>
        <label className="block">
          <span className="mb-1 block text-group text-text-secondary">{t('pro.standardWork.bump.why')}</span>
          <input
            value={changeNote}
            onChange={(e) => setChangeNote(e.target.value)}
            placeholder={t('pro.standardWork.bump.whyPlaceholder')}
            className={FIELD}
          />
        </label>
      </div>
      <div className="mt-5 flex justify-end gap-2">
        <Button variant="quiet" onClick={onClose} disabled={saving}>{t('common.cancel')}</Button>
        <Button variant="primary" onClick={() => void submit()} disabled={saving}>
          {t('pro.standardWork.bump.publish', { version: nextVersion })}
        </Button>
      </div>
    </Dialog>
  )
}
