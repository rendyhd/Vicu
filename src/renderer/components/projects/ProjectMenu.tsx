import { useMemo, useRef, useState, type RefObject } from 'react'
import {
  Archive,
  ArrowUpDown,
  Check,
  CheckCircle2,
  FolderInput,
  FolderOpen,
  FolderPlus,
  Inbox,
  Pencil,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
  Timer,
  Trash2,
  Users,
  EyeOff,
  Eye,
  Layers,
  ListPlus,
  Plus,
  ListOrdered,
  PauseCircle,
} from 'lucide-react'
import { Menu, MenuCheckItem, MenuItem, MenuSeparator } from '@/components/overlay/Menu'
import { Popover, type PopoverCloseReason } from '@/components/overlay/Popover'
import { useAppConfig } from '@/hooks/use-app-config'
import { useProjects } from '@/hooks/use-projects'
import { useSharedProjectActions } from '@/hooks/use-project-actions'
import { useProjectCategories, useProjectCategoryActions } from '@/hooks/use-project-categories'
import { useSidebarCollapsed } from '@/hooks/use-sidebar-collapsed'
import { normalizeHex } from '@/lib/constants'
import { childrenOf, descendantIds, effectiveParent, placeAt, TOP_LEVEL } from '@/lib/project-moves'
import { parseReviewFooter } from '@/lib/review-metadata'
import { effectivePermission } from '@/lib/collaboration'
import { projectActions, type ProjectSurface } from '@/stores/project-actions-store'
import type { Project } from '@/lib/vikunja-types'
import { parentOptions } from './ProjectDialog'
import { TaskOrderMenu } from './TaskOrderMenu'
import { canAddCategoryAbove, groupOfProject, type ProjectCategory } from '../../../shared/project-categories'
import { useProjectsWithoutIcon } from '@/hooks/use-project-icons'
import { usePro } from '@/hooks/use-pro'
import { InitiativeMenu, ProjectStatusMenu, ProjectTypeMenu } from '@/components/pro/ProjectProMenus'
import { useProUiStore } from '@/stores/pro-ui-store'
import { useNavigate } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'
import { CalendarRange } from 'lucide-react'
import { useProjectPlans } from '@/hooks/use-project-plans'
import { useWorkMode } from '@/hooks/use-work-mode'
import { useMarkWorkProject } from '@/hooks/use-work-marking'
import { useStandaloneProjects } from '@/hooks/use-standalone-projects'
import { useProjectTreeDoneCount } from '@/hooks/use-project-completed'
import { Briefcase } from 'lucide-react'

interface ParentPickerProps {
  anchorRef: RefObject<HTMLElement | null>
  project: Project
  projects: readonly Project[]
  inboxId: number
  onSelect: (parentId: number) => void
  onClose: (reason?: PopoverCloseReason) => void
}

/** "Move to": the top level and every project the project can go under, as a tree. */
function ParentPicker({ anchorRef, project, projects, inboxId, onSelect, onClose }: ParentPickerProps) {
  const { t } = useTranslation()
  const current = effectiveParent(project, projects)
  const options = useMemo(() => {
    const exclude = descendantIds(project.id, projects).add(project.id)
    if (inboxId) exclude.add(inboxId)
    return parentOptions(projects, exclude)
  }, [project.id, projects, inboxId])

  const withoutIcon = useProjectsWithoutIcon()
  const choose = (parentId: number) => {
    if (parentId !== current) onSelect(parentId)
    onClose()
  }

  const option = (key: string, label: string, parentId: number, depth: number, color?: string) => (
    <button
      key={key}
      type="button"
      role="option"
      tabIndex={-1}
      aria-selected={parentId === current}
      onClick={() => choose(parentId)}
      className="flex w-full items-center gap-2 py-1.5 pr-3 text-left text-xs text-[var(--text-primary)] hover:bg-[var(--bg-hover)] focus-visible:bg-[var(--bg-hover)]"
      style={{ paddingLeft: `${depth * 12 + 12}px` }}
    >
      {!withoutIcon.has(parentId) && <FolderOpen aria-hidden="true" className="h-3 w-3 shrink-0" style={{ color: color || 'var(--text-secondary)' }} strokeWidth={1.8} />}
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {parentId === current && <Check aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-[var(--accent-blue)]" />}
    </button>
  )

  return (
    <Popover anchorRef={anchorRef} onClose={onClose} placement="right-start" role="listbox" label={t('projects.menu.moveTo')} className="w-60 py-1">
      <div className="max-h-72 overflow-y-auto">
        {option('top', t('projects.menu.topLevel'), TOP_LEVEL, 0)}
        {options.map(({ project: item, depth }) =>
          option(String(item.id), item.title, item.id, depth + 1, normalizeHex(item.hex_color)),
        )}
      </div>
    </Popover>
  )
}

interface CategoryPickerProps {
  anchorRef: RefObject<HTMLElement | null>
  categories: readonly ProjectCategory[]
  /** The project's category now (null: none). */
  current: string | null
  onSelect: (categoryId: string | null) => void
  onNew: () => void
  onClose: (reason?: PopoverCloseReason) => void
}

/**
 * "Move to category" (cross-app semantics 13.4): the categories in display order, No category,
 * and New category, which asks for a name and puts the project in it.
 */
function CategoryPicker({ anchorRef, categories, current, onSelect, onNew, onClose }: CategoryPickerProps) {
  const { t } = useTranslation()
  const choose = (categoryId: string | null) => {
    if (categoryId !== current) onSelect(categoryId)
    onClose()
  }
  const option = (key: string, label: string, categoryId: string | null) => (
    <button
      key={key}
      type="button"
      role="option"
      tabIndex={-1}
      aria-selected={categoryId === current}
      onClick={() => choose(categoryId)}
      className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-[var(--text-primary)] hover:bg-[var(--bg-hover)] focus-visible:bg-[var(--bg-hover)]"
    >
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {categoryId === current && <Check aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-[var(--accent-blue)]" />}
    </button>
  )

  return (
    <Popover anchorRef={anchorRef} onClose={onClose} placement="right-start" role="listbox" label={t('projects.menu.moveToCategory')} className="w-56 py-1">
      <div className="max-h-72 overflow-y-auto">
        {categories.map((category) => option(category.id, category.name, category.id))}
        {option('none', t('projects.menu.noCategory'), null)}
        <button
          type="button"
          role="option"
          tabIndex={-1}
          aria-selected={false}
          onClick={() => {
            onNew()
            onClose()
          }}
          className="flex w-full items-center gap-2 border-t border-[var(--border-color)] px-3 py-1.5 text-left text-xs text-[var(--accent-blue)] hover:bg-[var(--bg-hover)] focus-visible:bg-[var(--bg-hover)]"
        >
          <Plus aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
          <span className="min-w-0 flex-1 truncate">{t('projects.menu.newCategory')}</span>
        </button>
      </div>
    </Popover>
  )
}

export interface ProjectMenuProps {
  project: Project
  /** Where the menu was opened: Rename and Add subproject work in place in the sidebar. */
  surface: ProjectSurface
  /** The button that opened it, or the point of a right-click. */
  anchorRef?: RefObject<HTMLElement | null>
  anchorPoint?: { x: number; y: number }
  /** Where focus goes when a dialog the menu opened closes (the row or button it came from). */
  opener?: HTMLElement | null
  onClose: () => void
}

type Sub = 'move' | 'category' | 'review' | 'sort' | 'pro-type' | 'pro-status' | 'pro-initiative' | null

/**
 * The one project menu, used by the sidebar (the … button and right-click), the project page
 * header and the Settings project list. An archived project offers Restore and Delete only.
 */
export function ProjectMenu({ project, surface, anchorRef, anchorPoint, opener = null, onClose }: ProjectMenuProps) {
  const moveRef = useRef<HTMLButtonElement>(null)
  const categoryRef = useRef<HTMLButtonElement>(null)
  const reviewRef = useRef<HTMLButtonElement>(null)
  const sortRef = useRef<HTMLButtonElement>(null)
  const proTypeRef = useRef<HTMLButtonElement>(null)
  const proStatusRef = useRef<HTMLButtonElement>(null)
  // Pro's project type and status (21.2), with the availability layer.
  const proOn = usePro().layer('availability')
  const portfolioOn = usePro().layer('portfolio')
  const proInitiativeRef = useRef<HTMLButtonElement>(null)
  // A 90-day plan (21.20), with the promises layer.
  const { t } = useTranslation()
  const navigate = useNavigate()
  const projectPlans = useProjectPlans()
  // Work and Personal (22.7): a tick that writes the project's own entry.
  const workMode = useWorkMode()
  const markWork = useMarkWorkProject()
  // Standalone lists (25.2): a tick that writes the project's own entry, plus Uncheck all (25.4).
  const standalone = useStandaloneProjects()
  const doneCount = useProjectTreeDoneCount(project.id, false, !project.is_archived)
  const [sub, setSub] = useState<Sub>(null)
  const { data } = useProjects()
  const { data: config } = useAppConfig()
  const { setCollapsed } = useSidebarCollapsed()
  const actions = useSharedProjectActions()
  const { categories, layout } = useProjectCategories()
  const categoryActions = useProjectCategoryActions()
  // Categories hold top-level projects only (cross-app semantics 13.2).
  const group = groupOfProject(layout, project.id)

  const projects = data?.flat ?? []
  const inboxId = config?.inbox_project_id ?? 0
  const isInbox = project.id === inboxId
  const reviewEnabled = config?.review?.enabled ?? true
  const excludeInbox = config?.review?.exclude_inbox ?? true
  const reviewState = parseReviewFooter(project.description).state
  const showReview = reviewEnabled && !(isInbox && excludeInbox)
  // Only a project admin may share it (cross-app semantics 9.7).
  const canShare = effectivePermission(project.max_permission, project.is_archived) === 2
  const label = t('projects.menu.actions', { title: project.title })

  // A picker or submenu closes the menu too once something was chosen; Escape or a press
  // elsewhere closes only that layer.
  const closeSub = (reason?: PopoverCloseReason) => {
    setSub(null)
    if (reason !== 'dismiss') onClose()
  }

  if (project.is_archived) {
    return (
      <Menu anchorRef={anchorRef} anchorPoint={anchorPoint} label={label} onClose={onClose}>
        <MenuItem icon={<RotateCcw />} onSelect={() => actions.restore(project)}>
          {t('projects.menu.restore')}
        </MenuItem>
        <MenuItem icon={<Trash2 />} danger onSelect={() => void actions.remove(project, opener)}>
          {t('projects.menu.delete')}
        </MenuItem>
      </Menu>
    )
  }

  return (
    <Menu anchorRef={anchorRef} anchorPoint={anchorPoint} label={label} onClose={onClose}>
      {surface !== 'page' && (
        <MenuItem icon={<Pencil />} shortcut="F2" onSelect={() => projectActions.startRename(project.id, surface)}>
          {t('projects.menu.rename')}
        </MenuItem>
      )}
      <MenuItem icon={<SlidersHorizontal />} onSelect={() => projectActions.openDialog({ kind: 'edit', project }, opener)}>
        {t('projects.menu.edit')}
      </MenuItem>
      {canShare && (
        <MenuItem icon={<Users />} onSelect={() => projectActions.openDialog({ kind: 'share', project }, opener)}>
          {t('projects.menu.share')}
        </MenuItem>
      )}
      <MenuItem
        icon={<FolderPlus />}
        onSelect={() => {
          if (surface === 'sidebar') {
            setCollapsed(project.id, false)
            projectActions.startCreate(project.id)
          } else {
            projectActions.openDialog({ kind: 'create', parentId: project.id }, opener)
          }
        }}
      >
        {t('projects.menu.addSubproject')}
      </MenuItem>
      {!isInbox && (
        <MenuItem
          ref={moveRef}
          icon={<FolderInput />}
          popup="listbox"
          expanded={sub === 'move'}
          onSelect={() => setSub((s) => (s === 'move' ? null : 'move'))}
        >
          {t('projects.menu.moveTo')}
        </MenuItem>
      )}
      {sub === 'move' && (
        <ParentPicker
          anchorRef={moveRef}
          project={project}
          projects={projects}
          inboxId={inboxId}
          onSelect={(parentId) => {
            const siblings = childrenOf(projects, parentId).filter((p) => p.id !== project.id)
            const placement = placeAt(projects, project.id, parentId, siblings.length)
            if (placement) actions.move(project, placement)
          }}
          onClose={closeSub}
        />
      )}
      {group && (
        <MenuItem
          ref={categoryRef}
          icon={<Layers />}
          popup="listbox"
          expanded={sub === 'category'}
          onSelect={() => setSub((s) => (s === 'category' ? null : 'category'))}
        >
          {t('projects.menu.moveToCategory')}
        </MenuItem>
      )}
      {sub === 'category' && group && (
        <CategoryPicker
          anchorRef={categoryRef}
          categories={categories}
          current={group.category?.id ?? null}
          onSelect={(categoryId) => void categoryActions.assign(project, categoryId)}
          onNew={() => projectActions.openDialog({ kind: 'category-new', project }, opener)}
          onClose={closeSub}
        />
      )}
      {group && surface !== 'page' && canAddCategoryAbove(layout, project.id) && (
        <MenuItem icon={<ListPlus />} onSelect={() => projectActions.openDialog({ kind: 'category-new', above: project }, opener)}>
          {t('projects.menu.addCategoryAbove')}
        </MenuItem>
      )}

      <MenuItem
        ref={sortRef}
        icon={<ArrowUpDown />}
        popup="menu"
        expanded={sub === 'sort'}
        onSelect={() => setSub((s) => (s === 'sort' ? null : 'sort'))}
      >
        {t('projects.menu.sortTasks')}
      </MenuItem>
      {sub === 'sort' && <TaskOrderMenu project={project} anchorRef={sortRef} onClose={closeSub} />}
      {proOn && !isInbox && (
        <>
          <MenuItem
            ref={proTypeRef}
            icon={<ListOrdered />}
            popup="menu"
            expanded={sub === 'pro-type'}
            onSelect={() => setSub((s) => (s === 'pro-type' ? null : 'pro-type'))}
          >
            {t('projects.menu.type')}
          </MenuItem>
          {sub === 'pro-type' && <ProjectTypeMenu project={project} anchorRef={proTypeRef} onClose={closeSub} />}
          <MenuItem
            ref={proStatusRef}
            icon={<PauseCircle />}
            popup="menu"
            expanded={sub === 'pro-status'}
            onSelect={() => setSub((s) => (s === 'pro-status' ? null : 'pro-status'))}
          >
            {t('projects.menu.status')}
          </MenuItem>
          {sub === 'pro-status' && <ProjectStatusMenu project={project} anchorRef={proStatusRef} onClose={closeSub} />}
        </>
      )}
      {portfolioOn && !isInbox && (
        <>
          <MenuItem
            ref={proInitiativeRef}
            icon={<Layers />}
            popup="menu"
            expanded={sub === 'pro-initiative'}
            onSelect={() => setSub((s) => (s === 'pro-initiative' ? null : 'pro-initiative'))}
          >
            {t('projects.menu.initiative')}
          </MenuItem>
          {sub === 'pro-initiative' && (
            <InitiativeMenu project={project} anchorRef={proInitiativeRef} onClose={closeSub} onAtCap={(id) => useProUiStore.getState().setAtCapStart(id)} />
          )}
        </>
      )}
      {projectPlans.on && !isInbox && (
        <MenuItem
          icon={<CalendarRange />}
          onSelect={() => {
            if (projectPlans.byProject.has(project.id)) void navigate({ to: '/project-plan/$projectId', params: { projectId: String(project.id) } })
            else useProUiStore.getState().open('pro-plan', { projectId: project.id })
          }}
        >
          {t('pro.plan.menu')}
        </MenuItem>
      )}

      {workMode.enabled && !isInbox && (
        <MenuCheckItem icon={<Briefcase />} checked={workMode.isWorkProject(project.id)} onSelect={() => void markWork(project, !workMode.isWorkProject(project.id))}>
          {t('workMode.workProject')}
        </MenuCheckItem>
      )}
      {!isInbox && (
        <MenuCheckItem
          icon={<EyeOff />}
          checked={standalone.isStandalone(project.id)}
          onSelect={() => standalone.setStandalone(project, !standalone.isStandalone(project.id))}
        >
          {t('projects.menu.standaloneList')}
        </MenuCheckItem>
      )}
      {doneCount !== undefined && doneCount > 0 && (
        <MenuItem icon={<RotateCcw />} onSelect={() => void actions.uncheckAll(project, opener)}>
          {t('projects.menu.uncheckAll')}
        </MenuItem>
      )}

      {(!isInbox || showReview) && <MenuSeparator />}
      {!isInbox && (
        <MenuItem icon={<Inbox />} onSelect={() => void actions.setInbox(project)}>
          {t('projects.menu.setAsInbox')}
        </MenuItem>
      )}
      {showReview && (
        <MenuItem
          ref={reviewRef}
          icon={<RefreshCw />}
          popup="menu"
          expanded={sub === 'review'}
          onSelect={() => setSub((s) => (s === 'review' ? null : 'review'))}
        >
          {t('projects.menu.review')}
        </MenuItem>
      )}
      {sub === 'review' && (
        <Menu anchorRef={reviewRef} placement="right-start" label={t('projects.menu.review')} onClose={closeSub}>
          {reviewState === 'excluded' ? (
            <MenuItem icon={<Eye />} onSelect={() => actions.setExcludedFromReview(project, false)}>
              {t('projects.menu.includeInReview')}
            </MenuItem>
          ) : (
            <>
              <MenuItem icon={<CheckCircle2 />} onSelect={() => actions.markReviewed(project)}>
                {t('projects.menu.markReviewed')}
              </MenuItem>
              <MenuItem icon={<Timer />} onSelect={() => projectActions.openDialog({ kind: 'cadence', project }, opener)}>
                {t('projects.menu.reviewCadence')}
              </MenuItem>
              <MenuItem icon={<EyeOff />} onSelect={() => actions.setExcludedFromReview(project, true)}>
                {t('projects.menu.excludeFromReview')}
              </MenuItem>
            </>
          )}
        </Menu>
      )}

      {!isInbox && (
        <>
          <MenuSeparator />
          <MenuItem icon={<Archive />} onSelect={() => void actions.archive(project, opener)}>
            {t('projects.menu.archive')}
          </MenuItem>
          <MenuItem icon={<Trash2 />} danger onSelect={() => void actions.remove(project, opener)}>
            {t('projects.menu.delete')}
          </MenuItem>
        </>
      )}
    </Menu>
  )
}
