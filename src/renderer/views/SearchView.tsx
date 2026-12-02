import { useSearch } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'
import { useSearchTasks } from '@/hooks/use-search-tasks'
import { useProjects } from '@/hooks/use-projects'
import { useStandaloneProjects } from '@/hooks/use-standalone-projects'
import { useMemo, useState } from 'react'
import { TaskList } from '@/components/task-list/TaskList'
import { TaskRow } from '@/components/task-list/TaskRow'
import { TaskRowGroup } from '@/components/task-list/TaskRowGroup'
import { ListSectionHeader } from '@/components/task-list/ListSectionHeader'
import { RowViewProvider } from '@/components/task-list/RowViewContext'
import { SearchFilterBar } from '@/components/search/SearchFilterBar'
import { searchFiltersActive, type SearchFilters } from '../../shared/search-filters'

// Results come from every project and are grouped only by open vs completed, so each row names its project.
// Search is not filtered by Work and Personal: a task of the other mode names its mode (22.4).
const ROW_VIEW = { showProject: true, showWorkMark: true }

export function SearchView() {
  const { t } = useTranslation()
  const { q } = useSearch({ from: '/search' })

  // They last while this page is open (contract section 17).
  const [filters, setFilters] = useState<SearchFilters>({})
  const filtered = searchFiltersActive(filters)
  const { data: tasks = [], isLoading } = useSearchTasks(q, filters)
  const { data: projects } = useProjects()
  const { standaloneIds } = useStandaloneProjects()
  const { openTasks, completedTasks } = useMemo(() => {
    const activeIds = new Set(projects?.flat.map((project) => project.id) ?? [])
    const visible = tasks.filter((task) => activeIds.has(task.project_id) && !standaloneIds.has(task.project_id))
    return {
      openTasks: visible.filter((task) => !task.done),
      completedTasks: visible.filter((task) => task.done),
    }
  }, [tasks, projects?.flat, standaloneIds])

  // One tree whatever the state: the chips stay under the title, and an open filter stays open while
  // its results load.
  const asked = !!q || filtered
  const isEmpty = !asked || (openTasks.length === 0 && completedTasks.length === 0)
  return (
    <RowViewProvider value={ROW_VIEW}>
      <TaskList
        title={q ? t('views.search.titleWithQuery', { query: q }) : t('views.search.title')}
        tasks={asked ? openTasks : []}
        empty={isEmpty}
        showNewTask={false}
        headerContent={<div className="px-4 pb-2"><SearchFilterBar filters={filters} onChange={setFilters} /></div>}
        emptyTitle={!asked ? t('views.search.enterQuery') : isLoading ? t('views.search.searching') : t('views.search.noTasks')}
        emptySubtitle={!asked ? t('views.search.useSearchBar') : isLoading ? undefined : filtered ? t('views.search.tryFewerFilters') : t('views.search.noResults', { query: q })}
      >
        {asked && completedTasks.length > 0 && (
          <section aria-label={t('views.search.completed')}>
            <ListSectionHeader
              level={1}
              title={t('views.search.completed')}
              count={completedTasks.length}
              className={openTasks.length > 0 ? 'mt-4' : undefined}
            />
            <TaskRowGroup>
              {completedTasks.map((task) => (
                <TaskRow key={task.id} task={task} />
              ))}
            </TaskRowGroup>
          </section>
        )}
      </TaskList>
    </RowViewProvider>
  )
}
