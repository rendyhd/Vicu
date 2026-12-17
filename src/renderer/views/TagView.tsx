import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useParams } from '@tanstack/react-router'
import { useTasks } from '@/hooks/use-tasks'
import { useLabels } from '@/hooks/use-labels'
import { useProjects } from '@/hooks/use-projects'
import { useFilters } from '@/hooks/use-filters'
import { useGatheredOrder } from '@/hooks/use-gathered-order'
import { useAppConfig } from '@/hooks/use-app-config'
import { useAddLabel } from '@/hooks/use-task-mutations'
import { usePrintable } from '@/stores/print-store'
import { withoutNestedSubtasks } from '@/lib/nested-subtasks'
import { TaskList } from '@/components/task-list/TaskList'
import { ProjectTaskGroup } from '@/components/task-list/ProjectTaskGroup'
import { RowViewProvider } from '@/components/task-list/RowViewContext'
import { ListSkeleton } from '@/components/shared/ListSkeleton'
import { useAvailabilityView } from '@/hooks/use-availability'
import { HiddenSummary, ViewSwitch } from '@/components/pro/ViewSwitch'
import { Link } from '@tanstack/react-router'
import { usePro } from '@/hooks/use-pro'
import { useProPrefs } from '@/hooks/use-pro-prefs'
import { parentTaskId, useWorkMode } from '@/hooks/use-work-mode'
import { WorkModeMore } from '@/components/task-list/WorkModeMore'
import { NO_SORT } from '../../shared/gathered-order'

export function TagView() {
  const { t } = useTranslation()
  const { labelId } = useParams({ from: '/tag/$labelId' })
  const lid = Number(labelId)
  const { data: labels } = useLabels()
  const { data: projects } = useProjects()
  const { data: config } = useAppConfig()
  const addLabel = useAddLabel()
  // A task added here goes to the Inbox (like Today) and gets this tag.
  const inboxProjectId = config?.inbox_project_id
  // The rows are all about this tag: they do not repeat it as a chip.
  const rowView = useMemo(() => ({ labelId: lid }), [lid])
  const labelName = labels?.find((l) => l.id === lid)?.title ?? t('views.tag.fallbackName')

  const params = useFilters({ view: 'tag', labelId: lid })
  const { data: tasks = [], isLoading } = useTasks(params)

  // Work and Personal (22.4): the screen shows the tasks the mode lists and says how many it holds
  // back, with a way to show them until the screen is left.
  const work = useWorkMode()
  const [shownAllFor, setShownAllFor] = useState<number | null>(null)
  const showAll = shownAllFor === lid
  const availability = useAvailabilityView(`tag.${lid}`)
  // Pro (21.5): a person label links to the person's page.
  const personPage = usePro().layer('promises') && useProPrefs().isPerson(lid)
  const { labeledAll, workHidden } = useMemo(() => {
    const activeIds = new Set(projects?.flat.map((project) => project.id) ?? [])
    const labeledRaw = tasks.filter((t) => activeIds.has(t.project_id) && t.labels?.some((l) => l.id === lid))
    const labeled = showAll ? labeledRaw : work.filter(labeledRaw, parentTaskId)
    // Filter first, then hide nested subtasks: a labeled subtask is shown even when its parent
    // lacks the label, and nests under its parent only when the parent is in the list too.
    return {
      labeledAll: withoutNestedSubtasks(labeled, { hideChildrenOfCompletedParents: false }),
      workHidden: withoutNestedSubtasks(labeledRaw, { hideChildrenOfCompletedParents: false }).length - withoutNestedSubtasks(labeled, { hideChildrenOfCompletedParents: false }).length,
    }
  }, [tasks, lid, projects?.flat, work.filter, showAll])
  const filtered = useMemo(() => availability.filter(labeledAll), [availability, labeledAll])
  const hiddenCount = availability.hidden(labeledAll)

  // Each project's tasks as the project has them (cross-app semantics 12.7).
  const gathered = useGatheredOrder(filtered, NO_SORT)
  const groups = useMemo(() => {
    const projectMap = new Map<number, { name: string; color?: string; tasks: typeof filtered }>()
    for (const task of gathered.sort(filtered)) {
      const pid = task.project_id
      if (!projectMap.has(pid)) {
        const project = projects?.flat.find((p) => p.id === pid)
        projectMap.set(pid, {
          name: project?.title ?? t('views.unknownProject'),
          color: project?.hex_color,
          tasks: [],
        })
      }
      projectMap.get(pid)!.tasks.push(task)
    }
    return Array.from(projectMap.values()).sort((a, b) =>
      a.name.localeCompare(b.name)
    )
  }, [filtered, gathered, projects?.flat, t])

  usePrintable(
    useMemo(
      () => ({
        viewTitle: labelName,
        sections: [{ groups: groups.map((g) => ({ heading: g.name, tasks: g.tasks })) }],
      }),
      [labelName, groups]
    )
  )

  if (isLoading) {
    return <ListSkeleton title={labelName} />
  }

  return (
    <RowViewProvider value={rowView}>
      <TaskList
        title={labelName}
        tasks={[]}
        projectId={inboxProjectId}
        showNewTask={!!inboxProjectId && !!projects?.flat.some((project) => project.id === inboxProjectId)}
        onTaskCreated={(task) => {
          if (!task.labels?.some((l) => l.id === lid)) addLabel.mutate({ taskId: task.id, labelId: lid })
        }}
        emptyTitle={t('views.tag.emptyTitle', { name: labelName })}
        empty={availability.on ? groups.length === 0 && hiddenCount === 0 : undefined}
        headerContent={availability.on || personPage ? (
          <>
            {personPage && (
              <Link to="/person/$labelId" params={{ labelId: String(lid) }} className="mx-6 mb-2 inline-block text-meta font-medium text-accent-blue hover:underline">
                {t('views.tag.openPage', { name: labelName })}
              </Link>
            )}
            {availability.on && <ViewSwitch view={availability.view} onChange={availability.setView} />}
          </>
        ) : undefined}
      >
        {groups.map((group) => (
          <ProjectTaskGroup key={group.name} level={1} name={group.name} color={group.color} tasks={group.tasks} order={gathered.order} />
        ))}
        <WorkModeMore count={workHidden} mode={work.mode} onShow={() => setShownAllFor(lid)} />
        {availability.on && availability.view === 'available' && (
          <HiddenSummary count={hiddenCount} onShow={() => availability.setView('remaining')} />
        )}
      </TaskList>
    </RowViewProvider>
  )
}
