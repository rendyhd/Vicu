import { Ban } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Tooltip } from '@/components/overlay/Tooltip'
import type { OpenBlocker } from '@/hooks/use-task-done'

/**
 * The Blocked mark (design system 4): a circle with a line through it and the count of open tasks
 * the row waits on, in the meta style, never a status colour. Hovering lists the titles.
 */
export function BlockedMark({ blockers }: { blockers: readonly OpenBlocker[] }) {
  const { t } = useTranslation()
  const count = blockers.length
  const titles = blockers.map((blocker) => blocker.title).filter((title): title is string => !!title)
  const hint = titles.length
    ? t('task.row.blockedByTitles', { titles: titles.join(', '), count })
    : t('task.row.blockedBy', { count })
  return (
    <Tooltip label={hint}>
      <span
        role="img"
        tabIndex={0}
        aria-label={t('task.row.blockedBy', { count })}
        className="inline-flex shrink-0 items-center gap-0.5 rounded-control outline-none focus-visible:ring-2 focus-visible:ring-accent-blue"
        data-blocked-mark={count}
      >
        <Ban className="h-3 w-3" aria-hidden />
        <span aria-hidden>{count}</span>
      </span>
    </Tooltip>
  )
}
