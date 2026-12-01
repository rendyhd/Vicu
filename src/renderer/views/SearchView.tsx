import { useSearch } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'
import { useSearchTasks } from '@/hooks/use-search-tasks'
import { useProjects } from '@/hooks/use-projects'
import { useStandaloneProjects } from '@/hooks/use-standalone-projects'
import { useMemo, useState } from 'react'
import { TaskList } from '@/components/task-list/TaskList'
import { RowViewProvider } from '@/components/task-list/RowViewContext'
import { SearchFilterBar } from '@/components/search/SearchFilterBar'
import { searchFiltersActive, type SearchFilters } from '../../shared/search-filters'

// Results come from every project and have no group headers, so each row names its project.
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
  const visibleTasks = useMemo(() => {
    const activeIds = new Set(projects?.flat.map((project) => project.id) ?? [])
    return tasks.filter((task) => activeIds.has(task.project_id) && !standaloneIds.has(task.project_id))
  }, [tasks, projects?.flat, standaloneIds])

  // One tree whatever the state: the chips stay under the title, and an open filter stays open while
  // its results load.
  const asked = !!q || filtered
  return (
    <RowViewProvider value={ROW_VIEW}>
      <TaskList
        title={q ? t('views.search.titleWithQuery', { query: q }) : t('views.search.title')}
        tasks={asked ? visibleTasks : []}
        showNewTask={false}
        headerContent={<div className="px-4 pb-2"><SearchFilterBar filters={filters} onChange={setFilters} /></div>}
        emptyTitle={!asked ? t('views.search.enterQuery') : isLoading ? t('views.search.searching') : t('views.search.noTasks')}
        emptySubtitle={!asked ? t('views.search.useSearchBar') : isLoading ? undefined : filtered ? t('views.search.tryFewerFilters') : t('views.search.noResults', { query: q })}
      />
    </RowViewProvider>
  )
}
