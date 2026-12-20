import { useEffect, useLayoutEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { useQueryClient } from '@tanstack/react-query'
import { useRouterState } from '@tanstack/react-router'
import { Dialog } from '../overlay/Dialog'
import { TaskRow } from './TaskRow'
import { TaskRowGroup } from './TaskRowGroup'
import { RowViewProvider } from './RowViewContext'
import { useSingleTask } from '@/hooks/use-single-task'
import { currentExpandedTaskId, useSelectionStore } from '@/stores/selection-store'
import { useTaskCardStore } from '@/stores/task-card-store'
import { toast } from '@/stores/toast-store'
import { openRequestDecision } from '@/lib/open-task'
import type { RowView } from '@/lib/row-anatomy'
import type { Task } from '@/lib/vikunja-types'

/** How often a waiting request looks whether the list it went to has settled. */
const WATCH_INTERVAL_MS = 100

/**
 * Watches a request to show a task (lib/open-task.ts). When no row has taken it once the app has
 * no request out (the list has what it will show), or after `OPEN_REQUEST_TTL_MS` at the latest,
 * the task opens in a card of its own. It also ends what the request kept listed (`revealedTaskIds`)
 * once the view it opened in is left.
 */
export function OpenRequestWatcher() {
  const qc = useQueryClient()
  const request = useSelectionStore((s) => s.openRequest)
  const revealing = useSelectionStore((s) => s.revealedTaskIds.size > 0)
  const pathname = useRouterState({ select: (s) => s.location.pathname })
  // The view the request was answered in: leaving it ends what the request kept listed.
  const answeredIn = useRef<string | null>(null)

  // Keep the live pathname in the selection store before child effects run so a departing route's
  // TaskRow never consumes an openRequest targeting another route.
  useLayoutEffect(() => {
    useSelectionStore.getState().setCurrentPathname(pathname)
    return () => useSelectionStore.getState().setCurrentPathname(null)
  }, [pathname])

  useEffect(() => {
    if (request) {
      answeredIn.current = null
      return
    }
    if (!revealing) {
      answeredIn.current = null
      return
    }
    if (answeredIn.current === null) answeredIn.current = pathname
    else if (answeredIn.current !== pathname) {
      answeredIn.current = null
      useSelectionStore.getState().clearRevealed()
    }
  }, [request, revealing, pathname])

  useEffect(() => {
    if (!request) return
    const started = Date.now()
    let quietSince: number | null = null
    const timer = window.setInterval(() => {
      const now = Date.now()
      if (qc.isFetching() > 0) quietSince = null
      else quietSince ??= now
      if (openRequestDecision(now - started, quietSince === null ? 0 : now - quietSince) === 'wait') return
      window.clearInterval(timer)
      const selection = useSelectionStore.getState()
      if (selection.openRequest !== request) return
      selection.clearOpenRequest(request.id)
      useTaskCardStore.getState().show(request.id, request.task)
    }, WATCH_INTERVAL_MS)
    return () => window.clearInterval(timer)
  }, [request, qc])

  return null
}

// The card stands on its own, so its row names the project the task is in.
const CARD_ROW_VIEW: RowView = { showProject: true }

/** The task a link asked for, in a card of its own over the page, when no list could show it. */
export function OpenTaskCardHost() {
  const card = useTaskCardStore((s) => s.card)
  if (!card) return null
  return <OpenTaskCard key={card.id} id={card.id} initial={card.task} />
}

function OpenTaskCard({ id, initial }: { id: number; initial: Task | null }) {
  const { t } = useTranslation()
  const close = useTaskCardStore((s) => s.close)
  const { data, error } = useSingleTask(id, initial)
  const task = data?.[0]
  // Closing the card (Escape, the title, a click outside the card) closes the dialog with it. A
  // subtask opened from it shows under it, so it is any open card that keeps the dialog.
  const anyExpanded = useSelectionStore((s) => s.expandedTaskId !== null)
  const wasExpanded = useRef(false)
  useEffect(() => {
    if (anyExpanded) wasExpanded.current = true
    else if (wasExpanded.current) close()
  }, [anyExpanded, close])
  // Deleted from the card: nothing left to show.
  useEffect(() => {
    if (data && data.length === 0) close()
  }, [data, close])
  useEffect(() => {
    if (!error) return
    toast.error(t('task.openCard.failed', { error: error.message }))
    close()
  }, [error, close, t])

  if (!task) return null
  const dismiss = () => {
    if (currentExpandedTaskId() !== null) useSelectionStore.getState().collapseAll()
    close()
  }
  return (
    // The card is the surface: the dialog around it draws nothing of its own, only the backdrop.
    <Dialog open onClose={dismiss} label={task.title} className="w-[720px] max-w-[94vw] border-0 bg-transparent py-2 shadow-none">

      <RowViewProvider value={CARD_ROW_VIEW}>
        <TaskRowGroup>
          <TaskRow task={task} />
        </TaskRowGroup>
      </RowViewProvider>
    </Dialog>
  )
}
