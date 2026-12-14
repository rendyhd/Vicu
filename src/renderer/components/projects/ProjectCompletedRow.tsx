import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ChevronRight, RotateCcw } from 'lucide-react'
import { cn } from '@/lib/cn'
import { normalizeHex } from '@/lib/constants'
import { TaskRow } from '@/components/task-list/TaskRow'
import { TaskRowGroup } from '@/components/task-list/TaskRowGroup'
import { RowViewProvider, useRowView } from '@/components/task-list/RowViewContext'
import { useProjectCompleted, useShowDoneSetting } from '@/hooks/use-project-completed'
import { useProjects } from '@/hooks/use-projects'
import { useStandaloneProjects } from '@/hooks/use-standalone-projects'
import { useSharedProjectActions } from '@/hooks/use-project-actions'
import type { Project, Task } from '@/lib/vikunja-types'

interface ProjectCompletedRowProps {
  projectId: number
  /** The project itself (used for Uncheck all); falls back to the cached project list. */
  project?: Project
  /** The tasks the open list above shows (a task held there after its completion is not listed twice). */
  shownAbove: readonly Task[]
  /** The project screen shows the other mode's tasks too ("Show" under the list, 22.4). */
  showAll?: boolean
}

/**
 * The end of a project's list, the Inbox's included, while "Show completed tasks" is on — or on
 * any standalone list regardless of that setting (cross-app semantics 12.6, 25.4): a folded quiet
 * row, "Completed" with the rolled-up count across the project and its active sections, that opens
 * on those done tasks, newest completion first, 20 at a time, with an "Uncheck all" action when
 * count > 0.
 */
export function ProjectCompletedRow(props: ProjectCompletedRowProps) {
  const { on } = useShowDoneSetting()
  const { isStandalone } = useStandaloneProjects()
  if (!on && !isStandalone(props.projectId)) return null
  return <CompletedSection {...props} />
}

function CompletedSection({ projectId, project: givenProject, shownAbove, showAll = false }: ProjectCompletedRowProps) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const listId = useId()
  const uncheckRef = useRef<HTMLButtonElement>(null)
  const { data: projectsData } = useProjects()
  const actions = useSharedProjectActions()
  const project = givenProject ?? projectsData?.all.find((candidate) => candidate.id === projectId)
  const projectsById = useMemo(
    () => new Map((projectsData?.all ?? []).map((candidate) => [candidate.id, candidate])),
    [projectsData?.all],
  )
  const { count, tasks, isLoading, isLoadingMore, error, hasMore, loadMore, retry } = useProjectCompleted(projectId, open, shownAbove, showAll)
  // The rows say the day of the completion in place of the due date; the rest of the view is kept.
  const outer = useRowView()
  const rowView = useMemo(() => ({ ...outer, doneDay: true }), [outer])

  // Fold again when the last completed task disappears so a later completion starts folded.
  useEffect(() => {
    if (count === 0 && open) setOpen(false)
  }, [count, open])

  // Hide the whole Completed section when there are no eligible completed tasks (contract 12.6).
  if (count === undefined || count === 0) return null

  return (
    <div className="mt-3 border-t border-border" data-project-completed>
      <div className="flex items-center">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={open ? listId : undefined}
          onClick={() => setOpen((value) => !value)}
          className="flex min-w-0 flex-1 items-center gap-2 px-6 py-2.5 text-left text-meta text-text-secondary transition-colors duration-fade-fast hover:bg-bg-hover hover:text-text"
        >
          <ChevronRight
            aria-hidden="true"
            className={cn('h-3.5 w-3.5 shrink-0 transition-transform duration-fade-fast', open && 'rotate-90')}
          />
          <span className="flex-1 font-medium">{t('views.project.completed.title')}</span>
          {count !== undefined && <span className="tabular-nums">{count}</span>}
        </button>
        {project && count !== undefined && count > 0 && (
          <button
            ref={uncheckRef}
            type="button"
            onClick={() => void actions.uncheckAll(project, uncheckRef.current, showAll)}
            className="mr-4 inline-flex shrink-0 items-center gap-1 rounded-control px-2 py-1 text-meta text-text-secondary transition-colors duration-fade-fast hover:bg-bg-hover hover:text-text"
          >
            <RotateCcw aria-hidden="true" className="h-3 w-3" />
            <span>{t('views.project.completed.uncheckAll')}</span>
          </button>
        )}
      </div>

      {open && (
        <div id={listId}>
          {tasks.length > 0 && (
            <RowViewProvider value={rowView}>
              <TaskRowGroup>
                {tasks.map((task) => {
                  const section = task.project_id !== projectId ? projectsById.get(task.project_id) : undefined
                  return (
                    <TaskRow
                      key={task.id}
                      task={task}
                      projectMeta={section ? { title: section.title, color: normalizeHex(section.hex_color) } : undefined}
                    />
                  )
                })}
              </TaskRowGroup>
            </RowViewProvider>
          )}
          {error && !isLoading ? (
            <div className="flex items-center gap-2 px-6 py-2 text-meta text-text-secondary">
              <span>{t('views.project.completed.failed')}</span>
              <button type="button" onClick={retry} className="rounded-control px-1.5 py-0.5 font-medium text-accent-blue hover:bg-bg-hover">
                {t('views.project.completed.retry')}
              </button>
            </div>
          ) : isLoading || isLoadingMore ? (
            <div className="px-6 py-2 text-meta text-text-secondary">{t('views.project.completed.loading')}</div>
          ) : hasMore ? (
            <div className="px-6 py-2">
              <button type="button" onClick={loadMore} className="rounded-control px-1.5 py-0.5 text-meta font-medium text-accent-blue hover:bg-bg-hover">
                {t('views.project.completed.showMore')}
              </button>
            </div>
          ) : null}
        </div>
      )}
    </div>
  )
}
