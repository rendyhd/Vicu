import { useState } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'
import { CalendarCheck2, Plus } from 'lucide-react'
import { cn } from '@/lib/cn'
import { SelectionPill } from './SelectionPill'
import { useLeadershipMeetings } from '@/hooks/use-leadership-meetings'
import { LeadershipMeetingDialog } from '@/components/pro/LeadershipMeetingDialog'

const ROW = 'relative flex h-8 items-center gap-2.5 rounded-control px-2.5 text-section font-medium text-text transition-colors'

/** Leadership meetings in the Pro sidebar: one quiet row per meeting with prep readiness + a New button. */
export function LeadershipMeetingNav({ currentPath }: { currentPath: string }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { on, meetings, readinessOf } = useLeadershipMeetings()
  const [adding, setAdding] = useState(false)
  if (!on) return null

  const open = (meetingId: string) =>
    void navigate({ to: '/leadership-meeting/$meetingId', params: { meetingId } })

  return (
    <div className="mt-2 border-t border-border pt-2" data-pro-leadership-meetings>
      <div className="flex items-center justify-between px-2.5 pb-1">
        <span className="text-caption uppercase tracking-wider text-text-secondary">
          {t('pro.leadershipMeetings.nav.heading')}
        </span>
        <button
          type="button"
          onClick={() => setAdding(true)}
          aria-label={t('pro.leadershipMeetings.nav.new')}
          className="flex h-5 w-5 items-center justify-center rounded-control text-text-secondary transition-colors hover:bg-bg-hover hover:text-text"
        >
          <Plus className="h-3.5 w-3.5" aria-hidden />
        </button>
      </div>
      {meetings.map((meeting) => {
        const path = `/leadership-meeting/${meeting.id}`
        const isActive = currentPath === path
        const { ready, total } = readinessOf(meeting.id)
        const allReady = total > 0 && ready === total
        return (
          <button
            key={meeting.id}
            type="button"
            onClick={() => open(meeting.id)}
            aria-current={isActive ? 'page' : undefined}
            className={cn(ROW, 'w-full', !isActive && 'hover:bg-[var(--bg-hover)]')}
          >
            <CalendarCheck2 className={cn('h-4 w-4 shrink-0', allReady ? 'text-status-done' : 'text-accent-blue')} aria-hidden />
            <span className="min-w-0 flex-1 truncate text-left">{meeting.value.name}</span>
            {total > 0 && (
              <span className={cn('text-caption tabular-nums', allReady ? 'text-status-done' : 'text-text-secondary')}>
                {allReady ? '✓' : `${ready}/${total}`}
              </span>
            )}
            {isActive && <SelectionPill />}
          </button>
        )
      })}
      {meetings.length === 0 && (
        <button
          type="button"
          onClick={() => setAdding(true)}
          className={cn(ROW, 'w-full font-normal text-text-secondary hover:bg-[var(--bg-hover)] hover:text-text')}
        >
          <Plus className="h-4 w-4" aria-hidden />
          <span className="flex-1 text-left">{t('pro.leadershipMeetings.nav.new')}</span>
        </button>
      )}
      {adding && <LeadershipMeetingDialog onClose={() => setAdding(false)} onSaved={open} />}
    </div>
  )
}
