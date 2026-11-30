import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useLogbookTasks } from '@/hooks/use-logbook-tasks'
import { useProjects } from '@/hooks/use-projects'
import { usePrintable } from '@/stores/print-store'
import { useDayKey } from '@/stores/day-store'
import { groupLogbookTasks, LOGBOOK_SEARCH_MAX_PAGES, requestedIsOlder, withRequestedTask } from '@/lib/logbook'
import { useDateFormat } from '@/hooks/use-date-format'
import { ListSectionHeader } from '@/components/task-list/ListSectionHeader'
import { TaskRow } from '@/components/task-list/TaskRow'
import { TaskRowGroup } from '@/components/task-list/TaskRowGroup'
import { RowViewProvider } from '@/components/task-list/RowViewContext'
import { useSelectionStore } from '@/stores/selection-store'
import { useSingleTask } from '@/hooks/use-single-task'
import type { RowView } from '@/lib/row-anatomy'
import { Inbox } from 'lucide-react'
import { EmptyState } from '@/components/shared/EmptyState'
import { PageHeader } from '@/components/shared/PageHeader'
import { ReadingScroll } from '@/components/layout/ReadingScroll'
import { SmartListIcon } from '@/components/shared/SmartListIcon'
import type { Task } from '@/lib/vikunja-types'

// A row of the Logbook is an ordinary task row (rendyhd/Vicu#80): it opens to its card, so a
// completed task can be read and changed like any other. It keeps the Logbook's look: a filled check,
// the title muted without the strike, and the time of the completion where a due date would be (the
// day is the group heading above). A task reopened here stays in the list as an ordinary open row
// until the user navigates away.
const LOGBOOK_ROW_VIEW: RowView = { logbook: true }

export function LogbookView() {
  const { t } = useTranslation()
  const { tasks, loaded, pageCount, isLoading, hasMore, isLoadingMore, moreError, loadMore, retryMore } = useLogbookTasks()
  const { data: projects } = useProjects()
  const dateFormat = useDateFormat()
  // Re-rendered when the local day rolls over, so "Today" becomes "Yesterday" at midnight.
  const dayKey = useDayKey()
  // A completed task a link asked for (Quick find, a reminder): the Logbook looks for it and shows it
  // where it belongs, even when the pages, Work and Personal or an archived project would not.
  const request = useSelectionStore((s) => s.openRequest)
  const revealed = useSelectionStore((s) => s.revealedTaskIds)
  const [placed, setPlaced] = useState<Task | null>(null)
  // Read through its own query, so the row follows what its card changes.
  const { data: placedNow } = useSingleTask(placed?.id ?? null, placed)
  const placedTask = placed ? (placedNow?.[0] ?? null) : null
  const visibleTasks = useMemo(() => {
    const activeIds = new Set(projects?.flat.map((project) => project.id) ?? [])
    const listed = tasks.filter((task) => activeIds.has(task.project_id) || revealed.has(task.id))
    return placedTask ? withRequestedTask(listed, placedTask) : listed
  }, [tasks, projects?.flat, revealed, placedTask])

  useEffect(() => {
    if (!request || isLoading || isLoadingMore) return
    const asked = [request.id, ...request.ancestors]
    // Its row, or a parent's row that opens it, is on screen and takes the request.
    if (visibleTasks.some((task) => asked.includes(task.id))) return
    const task = request.task
    // Only a completed task belongs here; anything else opens in a card of its own.
    if (!task?.done) return
    if (hasMore && !moreError && pageCount < LOGBOOK_SEARCH_MAX_PAGES && requestedIsOlder(task, loaded)) loadMore()
    else setPlaced(task)
  }, [request, isLoading, isLoadingMore, visibleTasks, hasMore, moreError, pageCount, loaded, loadMore])

  // Newest first, grouped by the day of the completion; the clock is read again at each render, and
  // useDayKey renders again at midnight.
  const groups = useMemo(
    () => groupLogbookTasks(visibleTasks, new Date(), dateFormat),
    // dayKey stands for the clock: a new local day regroups the rows.
    [visibleTasks, dateFormat, dayKey]
  )

  // The history loads a page at a time: the next page is asked for when the end of the list scrolls
  // into view (and by the button below, for anyone who cannot scroll).
  const scrollRef = useRef<HTMLDivElement>(null)
  const endRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const end = endRef.current
    if (!end || !hasMore || typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver(
      (entries) => { if (entries.some((entry) => entry.isIntersecting)) loadMore() },
      { root: scrollRef.current, rootMargin: '200px' }
    )
    observer.observe(end)
    return () => observer.disconnect()
  }, [hasMore, loadMore, visibleTasks.length])

  usePrintable(
    useMemo(() => ({ viewTitle: t('views.logbook.title'), sections: [{ groups: [{ tasks: visibleTasks }] }] }), [visibleTasks, t])
  )

  if (isLoading) {
    return (
      <div className="flex flex-1 items-center justify-center text-sm text-[var(--text-secondary)]">
        {t('views.logbook.loading')}
      </div>
    )
  }

  return (
    <div className="flex h-full flex-col">
      <PageHeader title={t('views.logbook.title')} icon={<SmartListIcon list="logbook" className="h-5 w-5" />} />

      <ReadingScroll ref={scrollRef}>
        {visibleTasks.length === 0 && !hasMore && !isLoadingMore && !moreError ? (
          <EmptyState icon={Inbox} identity="logbook" title={t('views.logbook.emptyTitle')} subtitle={t('views.logbook.emptySubtitle')} />
        ) : (
          <RowViewProvider value={LOGBOOK_ROW_VIEW}>
            {groups.map((group, index) => (
              <section key={`${index}:${group.title}`} aria-label={group.title || undefined}>
                {group.title !== '' && <ListSectionHeader level={1} title={group.title} />}
                <TaskRowGroup>
                  {group.rows.map(({ task }) => (
                    <TaskRow key={task.id} task={task} />
                  ))}
                </TaskRowGroup>
              </section>
            ))}
          </RowViewProvider>
        )}
        {moreError ? (
          <div className="flex items-center justify-center gap-2 px-6 py-3 text-xs text-[var(--text-secondary)]">
            <span>{t('views.logbook.loadMoreFailed')}</span>
            <button type="button" onClick={retryMore} className="text-[var(--accent-blue)] hover:underline">
              {t('views.logbook.tryAgain')}
            </button>
          </div>
        ) : isLoadingMore ? (
          <div className="px-6 py-3 text-center text-xs text-[var(--text-secondary)]">{t('views.logbook.loading')}</div>
        ) : hasMore ? (
          <div ref={endRef} className="flex justify-center px-6 py-3">
            <button
              type="button"
              onClick={loadMore}
              className="text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:underline"
            >
              {t('views.logbook.loadMore')}
            </button>
          </div>
        ) : null}
      </ReadingScroll>
    </div>
  )
}
