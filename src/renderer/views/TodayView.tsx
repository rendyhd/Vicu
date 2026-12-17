import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { t as translate } from '../../shared/i18n'
import { useTasks } from '@/hooks/use-tasks'
import { useProjects } from '@/hooks/use-projects'
import { useFilters } from '@/hooks/use-filters'
import { useGatheredOrder } from '@/hooks/use-gathered-order'
import { usePrintable } from '@/stores/print-store'
import { useDayKey } from '@/stores/day-store'
import { splitTodayOverdue } from '@/lib/today-overdue'
import { TaskList } from '@/components/task-list/TaskList'
import { ListSectionHeader } from '@/components/task-list/ListSectionHeader'
import { FollowUps } from '@/components/pro/FollowUps'
import { WorkTodaySection } from '@/components/pro/WorkTodaySection'
import { useFollowUps } from '@/hooks/use-follow-ups'
import { usePromisesDue } from '@/hooks/use-promises'
import { useParkedFilter } from '@/hooks/use-parked'
import { useWorkMode } from '@/hooks/use-work-mode'
import { useStandardWork } from '@/hooks/use-standard-work'
import { useLeadershipMeetings } from '@/hooks/use-leadership-meetings'
import { ProjectTaskGroup } from '@/components/task-list/ProjectTaskGroup'
import { openCount } from '@/lib/list-sections'
import { DueDateContextProvider } from '@/components/task-list/TaskDueBadge'
import { useDateFormat } from '@/hooks/use-date-format'
import { formatDateDisplay } from '@/lib/date-display'
import { api } from '@/lib/api'
import { showRoutinesInToday, type Task } from '@/lib/vikunja-types'
import { useAppConfig } from '@/hooks/use-app-config'
import { RoutineTodaySection } from '@/components/routines/RoutineTodaySection'
import { useRoutines } from '@/hooks/use-routines'
import { isFinished } from '@/lib/routines'
import { ListSkeleton } from '@/components/shared/ListSkeleton'
import { NextUpcomingOffer } from '@/components/task-list/NextUpcomingOffer'
import { DUE_DATE_SORT } from '../../shared/gathered-order'

function groupByProject(tasks: Task[], projectsFlat?: { id: number; title: string; hex_color?: string }[]) {
  const activeIds = new Set(projectsFlat?.map((project) => project.id) ?? [])
  const byProject = new Map<number, { name: string; color?: string; tasks: Task[] }>()
  for (const task of tasks) {
    const pid = task.project_id
    if (!activeIds.has(pid)) continue
    if (!byProject.has(pid)) {
      byProject.set(pid, {
        name: projectsFlat?.find((p) => p.id === pid)?.title ?? translate('views.unknownProject'),
        color: projectsFlat?.find((p) => p.id === pid)?.hex_color,
        tasks: [],
      })
    }
    byProject.get(pid)!.tasks.push(task)
  }
  return Array.from(byProject.values()).sort((a, b) => a.name.localeCompare(b.name))
}

export function TodayView() {
  const { t } = useTranslation()
  const params = useFilters({ view: 'today' })
  const { data: tasks = [], isLoading } = useTasks(params, true, true)
  const { data: projects } = useProjects()
  const { data: config } = useAppConfig()
  const workMode = useWorkMode()
  const standardWork = useStandardWork()
  const leadershipMeetings = useLeadershipMeetings()
  // Wait for the config, so a turned-off section does not flash in (and fetch routines) on start.
  // In Work mode, habits (Routines) stay hidden and Standard Work takes their place.
  const routinesShown = !!config && showRoutinesInToday(config) && workMode.mode !== 'work'
  // The routines section draws itself, so Today is only empty once it has nothing left to show either.
  const routines = useRoutines({ enabled: routinesShown })
  const routinesLeft = routinesShown && (routines.isLoading || routines.today.some((o) => !isFinished(o.status)))
  const workStripVisible = standardWork.on && (standardWork.dueToday.length > 0 || leadershipMeetings.meetings.length > 0)
  const [inboxProjectId, setInboxProjectId] = useState<number | undefined>()
  // The local day: re-read when it rolls over at midnight (or after sleep), so a task added to Today
  // after midnight is dated today, not yesterday, and the overdue / due-today split follows.
  const dayKey = useDayKey()
  const today = useMemo(() => new Date(), [dayKey])

  useEffect(() => {
    api.getConfig().then((config) => {
      if (config?.inbox_project_id) {
        setInboxProjectId(config.inbox_project_id)
      }
    })
  }, [])

  const withoutParked = useParkedFilter()
  const split = useMemo(() => {
    const activeIds = new Set(projects?.flat.map((project) => project.id) ?? [])
    // Local calendar date: overdue is before today, Today is today whatever the time of day. The
    // same split feeds the app icon badge, so the two cannot disagree.
    const { overdue, today } = splitTodayOverdue(withoutParked(tasks), activeIds, new Date())
    return { overdue, today }
  }, [tasks, projects?.flat, dayKey, withoutParked])
  // Pro (21.6, decision 10): promises of theirs that are due come first, to get a verdict. Off,
  // there are none and the lists are as before.
  const promises = usePromisesDue(useMemo(() => [...split.overdue, ...split.today], [split]))
  const followUps = useFollowUps()
  const { overdueTasks, todayTasks } = useMemo(() => {
    if (promises.due.length === 0) return { overdueTasks: split.overdue, todayTasks: split.today }
    const asked = new Set(promises.due.map((task) => task.id))
    return { overdueTasks: split.overdue.filter((task) => !asked.has(task.id)), todayTasks: split.today.filter((task) => !asked.has(task.id)) }
  }, [split, promises.due])

  // By due date, and tasks with the same one as their project has them (cross-app semantics 12.7).
  const gathered = useGatheredOrder(useMemo(() => [...overdueTasks, ...todayTasks], [overdueTasks, todayTasks]), DUE_DATE_SORT)
  const overdueGroups = useMemo(
    () => groupByProject(gathered.sort(overdueTasks), projects?.flat),
    [gathered, overdueTasks, projects?.flat]
  )
  const todayGroups = useMemo(
    () => groupByProject(gathered.sort(todayTasks), projects?.flat),
    [gathered, todayTasks, projects?.flat]
  )

  usePrintable(
    useMemo(
      () => ({
        viewTitle: t('views.today.title'),
        sections: [
          ...(overdueGroups.length > 0
            ? [{ heading: t('views.today.overdue'), groups: overdueGroups.map((g) => ({ heading: g.name, tasks: g.tasks })) }]
            : []),
          ...(todayGroups.length > 0
            ? [{ heading: overdueGroups.length > 0 ? t('views.today.title') : undefined, groups: todayGroups.map((g) => ({ heading: g.name, tasks: g.tasks })) }]
            : []),
        ],
      }),
      [overdueGroups, todayGroups, t]
    )
  )

  const dateFormat = useDateFormat()
  const now = new Date()
  const dateStr = formatDateDisplay('header.full', now, now, true, dateFormat)

  // Empty after having had tasks in this visit (the last one was done): All clear warms in and offers
  // the next upcoming task. Empty from the start it simply shows.
  const empty = overdueTasks.length === 0 && todayTasks.length === 0 && promises.due.length === 0 && followUps.count === 0 && !routinesLeft && !workStripVisible
  const hadTasks = useRef(false)
  if (!empty) hadTasks.current = true
  const justCleared = empty && hadTasks.current

  if (isLoading) {
    return <ListSkeleton title={t('views.today.title')} identity="today" subtitle={dateStr} />
  }

  return (
    <DueDateContextProvider value="row.inToday">
      <TaskList
        title={t('views.today.title')}
        identity="today"
        tasks={[]}
        projectId={inboxProjectId}
        showNewTask={!!inboxProjectId && projects?.flat.some((project) => project.id === inboxProjectId)}
        defaultDueDate={today}
        subtitle={dateStr}
        empty={empty}
        emptyTitle={t('views.today.emptyTitle')}
        emptySubtitle={t('views.today.emptySubtitle')}
        emptyWarm={justCleared}
        emptyExtra={empty ? <NextUpcomingOffer /> : undefined}
      >
        <FollowUps />
        <WorkTodaySection />
        {routinesShown && <RoutineTodaySection onToday />}
        {overdueTasks.length > 0 && (
          <div>
            <ListSectionHeader level={1} title={t('views.today.overdue')} count={openCount(overdueTasks)} tone="overdue" />
            {overdueGroups.map((group) => (
              <ProjectTaskGroup key={group.name} level={2} name={group.name} color={group.color} tasks={group.tasks} order={gathered.order} />
            ))}
          </div>
        )}

        {todayTasks.length > 0 && (
          <div>
            {overdueTasks.length > 0 && (
              <ListSectionHeader level={1} title={t('views.today.title')} count={openCount(todayTasks)} />
            )}
            {/* Without an Overdue section above, the projects are the top level of the list. */}
            {todayGroups.map((group) => (
              <ProjectTaskGroup
                key={group.name}
                level={overdueTasks.length > 0 ? 2 : 1}
                name={group.name}
                color={group.color}
                tasks={group.tasks}
                order={gathered.order}
              />
            ))}
          </div>
        )}
      </TaskList>
    </DueDateContextProvider>
  )
}
