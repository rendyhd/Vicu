import { t } from '../../shared/i18n'
import type { Task } from '@/lib/vikunja-types'
import { confirmDelete } from '@/lib/confirm-bridge'
import { unfinishedDescendants } from '@/lib/task-hierarchy'

export async function confirmTaskCompletion(task: Task): Promise<boolean> {
  const count = unfinishedDescendants(task).length
  if (count === 0) return true
  return confirmDelete(
    t('taskActions.completeWithSubtasks', { count }),
    { force: true, confirmLabel: t('taskActions.completeAll'), destructive: false },
  )
}
