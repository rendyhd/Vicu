import { useNavigate } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'
import { Checkbox } from '@/components/shared/Checkbox'
import { useStandardWork } from '@/hooks/use-standard-work'
import { useLeadershipMeetings } from '@/hooks/use-leadership-meetings'
import { cn } from '@/lib/cn'
import { cadenceOf, isRunCompleted, runOf } from '../../../shared/pro/standard-work'
import { isoWeekNumber } from '../../../shared/pro/leadership-meetings'

/**
 * Quiet Today integration for Work Mode (Pro):
 * - Today's due Standard Work items (replaces personal habits in Work mode)
 * - Leadership Meetings for the current week with prep readiness
 * Renders nothing when Pro is off or there are no standards or meetings yet.
 */
export function WorkTodaySection() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const sw = useStandardWork()
  const lm = useLeadershipMeetings()

  if (!sw.on) return null
  if (sw.dueToday.length === 0 && lm.meetings.length === 0) return null

  const doneCount = sw.dueToday.filter((item) => isRunCompleted(runOf(item.value, sw.today))).length
  const weekLabel = `W${isoWeekNumber(lm.currentWeek)}`

  return (
    <div className="space-y-4 px-6 pb-2" data-pro-work-today>
      {sw.dueToday.length > 0 && (
        <section className="space-y-1">
          <div className="flex items-baseline justify-between border-b border-border pb-1">
            <h2 className="text-caption font-semibold uppercase tracking-wider text-text-secondary">
              {t('pro.standardWork.title')} · {doneCount}/{sw.dueToday.length}
            </h2>
            <button
              type="button"
              onClick={() => void navigate({ to: '/standard-work' })}
              className="text-caption text-accent-blue hover:underline"
            >
              {t('pro.standardWork.todayAll')}
            </button>
          </div>
          <div>
            {sw.dueToday.map((item) => {
              const done = isRunCompleted(runOf(item.value, sw.today))
              const c = cadenceOf(item.value.cadence)
              return (
                <div
                  key={item.id}
                  className="flex items-center gap-3 rounded-control px-2 py-1.5 transition-colors duration-fade-fast hover:bg-bg-hover"
                >
                  <Checkbox
                    checked={done}
                    onChange={() => void sw.toggleDone(item.id)}
                    aria-label={item.value.title}
                  />
                  <button
                    type="button"
                    onClick={() => void navigate({ to: '/standard-work' })}
                    className={cn(
                      'min-w-0 flex-1 truncate text-left text-task-title text-text',
                      done && 'line-through text-text-secondary',
                    )}
                  >
                    {item.value.title}
                  </button>
                  <span className="shrink-0 text-caption text-text-secondary">
                    {c === 'daily'
                      ? (item.value.time || `v${item.value.version}`)
                      : `${c === 'weekly' ? t('pro.standardWork.cadence.weekly') : t('pro.standardWork.cadence.monthly')} · v${item.value.version}`}
                  </span>
                </div>
              )
            })}
          </div>
        </section>
      )}

      {lm.meetings.length > 0 && (
        <section className="space-y-1">
          <div className="flex items-baseline justify-between border-b border-border pb-1">
            <h2 className="text-caption font-semibold uppercase tracking-wider text-text-secondary">
              {t('pro.leadershipMeetings.todayHeading', { week: weekLabel })}
            </h2>
          </div>
          <div>
            {lm.meetings.map((meeting) => {
              const { ready, total } = lm.readinessOf(meeting.id)
              const allReady = total > 0 && ready === total
              return (
                <button
                  key={meeting.id}
                  type="button"
                  onClick={() =>
                    void navigate({
                      to: '/leadership-meeting/$meetingId',
                      params: { meetingId: meeting.id },
                    })
                  }
                  className="flex w-full items-center justify-between gap-3 rounded-control px-2 py-1.5 text-left transition-colors duration-fade-fast hover:bg-bg-hover"
                >
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-task-title text-text">{meeting.value.name}</div>
                    {meeting.value.schedule && (
                      <div className="text-caption text-text-secondary">{meeting.value.schedule}</div>
                    )}
                  </div>
                  {total > 0 && (
                    <span className={cn('shrink-0 text-caption tabular-nums', allReady ? 'text-status-done' : 'text-text-secondary')}>
                      {allReady
                        ? t('pro.leadershipMeetings.ready')
                        : t('pro.leadershipMeetings.preppedShort', { ready, total })}
                    </span>
                  )}
                </button>
              )
            })}
          </div>
        </section>
      )}
    </div>
  )
}
