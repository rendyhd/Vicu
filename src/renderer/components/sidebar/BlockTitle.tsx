import { ChevronRight } from 'lucide-react'
import { cn } from '@/lib/cn'

interface BlockTitleProps {
  title: string
  collapsed: boolean
  onToggle: () => void
  /** The id of what the block shows while it is open. */
  controls: string
}

/**
 * The name of a sidebar block (PROJECTS, LISTS, LABELS) as the button that folds the block to its
 * header and opens it again, with the chevron of Pro's header (Vicu-Mobile issue 129).
 * The negative margin keeps the name where it stood before it was a button.
 */
export function BlockTitle({ title, collapsed, onToggle, controls }: BlockTitleProps) {
  return (
    <button
      type="button"
      aria-expanded={!collapsed}
      aria-controls={collapsed ? undefined : controls}
      onClick={onToggle}
      className="-ml-1 flex h-5 min-w-0 items-center gap-1 rounded-control px-1 text-caption uppercase tracking-wider text-text-secondary transition-colors hover:bg-bg-hover hover:text-text"
    >
      <span className="truncate">{title}</span>
      <ChevronRight
        aria-hidden="true"
        className={cn('h-3 w-3 shrink-0 transition-transform duration-fade-fast motion-reduce:transition-none', !collapsed && 'rotate-90')}
        strokeWidth={2}
      />
    </button>
  )
}
