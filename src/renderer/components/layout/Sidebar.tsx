import { Fragment, useId } from 'react'
import { useTranslation } from 'react-i18next'
import { Plus, Sparkles } from 'lucide-react'
import { useDroppable } from '@dnd-kit/core'
import { QuickFind } from '@/components/sidebar/QuickFind'
import { WorkModeSwitch } from '@/components/sidebar/WorkModeSwitch'
import { SmartListNav } from '@/components/sidebar/SmartListNav'
import { ProNav } from '@/components/sidebar/ProNav'
import { FocusBanner } from '@/components/pro/FocusBanner'
import { CustomListNav } from '@/components/sidebar/CustomListNav'
import { ProjectTree } from '@/components/sidebar/ProjectTree'
import { TagList } from '@/components/sidebar/TagList'
import { BlockTitle } from '@/components/sidebar/BlockTitle'
import { SidebarFooter } from '@/components/sidebar/SidebarFooter'
import { useSidebarActions } from '@/stores/sidebar-store'
import { projectActions } from '@/stores/project-actions-store'
import { useRootDropActive } from '@/stores/project-drop-store'
import { useAskStore } from '@/stores/ask-store'
import { useAiReady } from '@/hooks/use-ai'
import { useSidebarSections } from '@/hooks/use-sidebar-layout'
import { useSidebarBlockCollapsed } from '@/hooks/use-sidebar-collapsed'
import type { SidebarBlock } from '../../../shared/sidebar-layout'
import { shortcutHint } from '@/lib/shortcut-hint'
import { cn } from '@/lib/cn'

const PROJECT_ROOT_ID = 'project-root-sidebar'

/**
 * The PROJECTS header and the projects. The name folds the block to this header; + adds a project
 * in place, opening the block first so the new row shows; a project dropped on the header goes to
 * the top level, folded or not.
 */
function ProjectsBlock() {
  const { t } = useTranslation()
  const { setNodeRef } = useDroppable({ id: PROJECT_ROOT_ID, data: { type: 'project-root' } })
  const dropActive = useRootDropActive(PROJECT_ROOT_ID)
  const { collapsed, setCollapsed } = useSidebarBlockCollapsed('projects')
  const treeId = useId()

  return (
    <>
      <div ref={setNodeRef} className="px-2 pb-1 pt-3">
        <div
          className={cn(
            'flex items-center justify-between rounded-control px-2',
            dropActive && 'bg-accent-blue/15 ring-1 ring-[var(--accent-blue)]',
          )}
        >
          <BlockTitle
            title={t('sidebarNav.sections.projects')}
            collapsed={collapsed}
            onToggle={() => setCollapsed(!collapsed)}
            controls={treeId}
          />
          <button
            type="button"
            onClick={() => {
              if (collapsed) setCollapsed(false)
              projectActions.startCreate(0)
            }}
            className="flex h-5 w-5 items-center justify-center rounded-control text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            aria-label={t('sidebarNav.sections.newProject')}
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
      {!collapsed && <div id={treeId}><ProjectTree /></div>}
    </>
  )
}

/** Ask, next to Search (docs/ai-assistant.md): shown while Ask is ready; Mod+J does the same. */
function AskButton() {
  const { t } = useTranslation()
  const ready = useAiReady()
  const open = useAskStore((s) => s.open)
  if (!ready.ask) return null
  return (
    <button
      type="button"
      aria-label={t('sidebarNav.ask.label')}
      aria-pressed={open}
      title={t('sidebarNav.ask.title', { shortcut: shortcutHint('Mod+J', window.api.platform === 'darwin') })}
      onClick={() => useAskStore.getState().setOpen(!open)}
      className={cn(
        'flex h-8 w-8 shrink-0 items-center justify-center rounded-control border border-[var(--border-color)] transition-colors',
        open
          ? 'bg-accent-blue/15 text-accent-blue'
          : 'bg-[var(--bg-secondary)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]',
      )}
    >
      <Sparkles className="h-4 w-4" aria-hidden="true" />
    </button>
  )
}

/** The LABELS header with its + and the labels; the name folds the block to this header. */
function LabelsBlock() {
  const { t } = useTranslation()
  const { openLabelDialog } = useSidebarActions()
  const { collapsed, setCollapsed } = useSidebarBlockCollapsed('labels')
  const listId = useId()
  return (
    <>
      <div className="px-4 pb-1 pt-3">
        <div className="flex items-center justify-between">
          <BlockTitle
            title={t('sidebarNav.sections.labels')}
            collapsed={collapsed}
            onToggle={() => setCollapsed(!collapsed)}
            controls={listId}
          />
          <button
            type="button"
            onClick={() => openLabelDialog()}
            className="flex h-5 w-5 items-center justify-center rounded-control text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            aria-label={t('sidebarNav.sections.newLabel')}
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
      <TagList collapsed={collapsed} listId={listId} />
    </>
  )
}

/** One of the sidebar's blocks (Settings → General → Sidebar arranges them among the smart lists). */
function SidebarBlockSection({ block }: { block: SidebarBlock }) {
  if (block === 'pro') {
    return (
      <div className="pt-2">
        <FocusBanner />
        <ProNav />
      </div>
    )
  }
  return (
    <div className="pb-2" data-sidebar-block={block}>
      {block === 'projects' && <ProjectsBlock />}
      {block === 'lists' && <CustomListNav />}
      {block === 'labels' && <LabelsBlock />}
    </div>
  )
}

export function Sidebar() {
  // The person's order of the smart lists and the blocks. The lists under the last block stay in
  // view at the bottom; everything else between search and the footer scrolls as one.
  const sections = useSidebarSections()
  const scrolling = sections.filter((section) => !(section.kind === 'views' && section.pinned))
  const pinned = sections.find((section) => section.kind === 'views' && section.pinned)
  const firstLists = sections.find((section) => section.kind === 'views')

  return (
    <div className="isolate flex h-full flex-col">
      <WorkModeSwitch />
      <div className="flex items-center gap-1.5 px-2 pt-2">
        <div role="search" className="min-w-0 flex-1">
          <QuickFind />
        </div>
        <AskButton />
      </div>

      {/* The smart lists and Pro's section scroll too: with Pro on they can fill the height, and a
          scroller under them was then a few rows tall. */}
      <div className="relative min-h-0 flex-1 overflow-y-auto">
        {scrolling.map((section, index) => (
          <Fragment key={section.key}>
            {index > 0 && <div className="mx-4 border-t border-[var(--border-color)]" />}
            {section.kind === 'views'
              ? <SmartListNav items={section.items} label={section === firstLists ? 'lists' : null} />
              : <SidebarBlockSection block={section.block} />}
          </Fragment>
        ))}
      </div>

      {pinned?.kind === 'views' && (
        <SmartListNav items={pinned.items} label={pinned === firstLists ? 'lists' : 'more'} pinned />
      )}
      <SidebarFooter />
    </div>
  )
}
