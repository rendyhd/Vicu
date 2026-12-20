import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Dialog } from '@/components/overlay/Dialog'
import { Button } from '@/components/shared/Button'
import { confirmDelete } from '@/lib/confirm-bridge'
import { useGroups } from '@/hooks/use-groups'
import { defaultNewLeadershipMeeting, useLeadershipMeetings } from '@/hooks/use-leadership-meetings'
import type { LeadershipMeetingItem } from '../../../shared/pro/leadership-meetings'

const FIELD = 'w-full rounded-control border border-border bg-bg-page px-2.5 py-1.5 text-meta text-text focus:border-accent-blue focus:outline-none'

export interface LeadershipMeetingDialogProps {
  meeting?: LeadershipMeetingItem | null
  onClose: () => void
  onSaved?: (id: string) => void
  onDeleted?: () => void
}

/** Create or edit a leadership meeting's name, rhythm, and optional Pro group link. */
export function LeadershipMeetingDialog({ meeting, onClose, onSaved, onDeleted }: LeadershipMeetingDialogProps) {
  const { t } = useTranslation()
  const { groups } = useGroups()
  const { saveMeeting, deleteMeeting } = useLeadershipMeetings()
  const [name, setName] = useState(meeting?.value.name ?? '')
  const [schedule, setSchedule] = useState(meeting?.value.schedule ?? '')
  const [groupLabel, setGroupLabel] = useState<number | null>(meeting?.value.group_label ?? null)
  const [saving, setSaving] = useState(false)

  const submit = async () => {
    const trimmed = name.trim()
    if (!trimmed) return
    setSaving(true)
    const base = meeting?.value ?? defaultNewLeadershipMeeting()
    const savedId = await saveMeeting(meeting?.id ?? null, {
      ...base,
      name: trimmed,
      schedule: schedule.trim() || null,
      group_label: groupLabel,
    })
    setSaving(false)
    if (!savedId) return
    onSaved?.(savedId)
    onClose()
  }

  const remove = async () => {
    if (!meeting) return
    const ok = await confirmDelete(t('pro.leadershipMeetings.dialog.confirmDelete', { name: meeting.value.name }), { force: true })
    if (!ok) return
    setSaving(true)
    const deleted = await deleteMeeting(meeting.id)
    setSaving(false)
    if (!deleted) return
    onDeleted?.()
    onClose()
  }

  return (
    <Dialog
      open
      label={meeting ? t('pro.leadershipMeetings.dialog.edit') : t('pro.leadershipMeetings.dialog.new')}
      onClose={onClose}
      className="w-[420px] max-w-[92vw] p-5"
    >
      <h2 className="mb-4 text-card-title text-text">
        {meeting ? t('pro.leadershipMeetings.dialog.edit') : t('pro.leadershipMeetings.dialog.new')}
      </h2>
      <div className="space-y-3">
        <label className="block">
          <span className="mb-1 block text-group text-text-secondary">{t('pro.leadershipMeetings.dialog.name')}</span>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={t('pro.leadershipMeetings.dialog.namePlaceholder')}
            autoFocus
            className={FIELD}
          />
        </label>
        <label className="block">
          <span className="mb-1 block text-group text-text-secondary">{t('pro.leadershipMeetings.dialog.schedule')}</span>
          <input
            value={schedule}
            onChange={(e) => setSchedule(e.target.value)}
            placeholder={t('pro.leadershipMeetings.dialog.schedulePlaceholder')}
            className={FIELD}
          />
        </label>
        {groups.length > 0 && (
          <label className="block">
            <span className="mb-1 block text-group text-text-secondary">{t('pro.leadershipMeetings.dialog.linkedGroup')}</span>
            <select
              value={groupLabel ?? ''}
              onChange={(e) => setGroupLabel(e.target.value ? Number(e.target.value) : null)}
              className={FIELD}
            >
              <option value="">{t('pro.leadershipMeetings.dialog.noGroup')}</option>
              {groups.map((g) => (
                <option key={g.id} value={g.label}>{g.name}</option>
              ))}
            </select>
            <span className="mt-1 block text-caption text-text-secondary">{t('pro.leadershipMeetings.dialog.linkedGroupHint')}</span>
          </label>
        )}
      </div>
      <div className="mt-5 flex items-center justify-between gap-2">
        {meeting ? (
          <Button variant="quiet" danger onClick={() => void remove()} disabled={saving}>
            {t('common.delete')}
          </Button>
        ) : <span />}
        <div className="flex items-center gap-2">
          <Button variant="quiet" onClick={onClose} disabled={saving}>{t('common.cancel')}</Button>
          <Button variant="primary" onClick={() => void submit()} disabled={saving || !name.trim()}>
            {t('pro.leadershipMeetings.dialog.save')}
          </Button>
        </div>
      </div>
    </Dialog>
  )
}
