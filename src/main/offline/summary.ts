import type { QueuedAction } from './types'
import { t, type TranslationKey } from '../../shared/i18n'

function quoted(title: string | undefined): string {
  return title ? `"${title}"` : ''
}

/** Temp id -> title of the pending create, so a change to a task that does not exist yet can still be named. */
export function pendingCreateTitles(actions: readonly QueuedAction[]): Map<number, string> {
  const titles = new Map<number, string>()
  for (const a of actions) {
    if (a.type === 'create' && typeof a.fields.title === 'string') titles.set(a.tempId, a.fields.title)
  }
  return titles
}

/** What to call the task an action belongs to: its title, else the title of its pending create, else its id. */
function taskLabel(action: QueuedAction, titles: ReadonlyMap<number, string>): string {
  if (action.type === 'create') {
    return quoted(typeof action.fields.title === 'string' ? action.fields.title : action.title) || t('system.offline.summary.newTask')
  }
  if (action.title) return quoted(action.title)
  const pendingTitle = titles.get(action.taskId)
  if (pendingTitle) return quoted(pendingTitle)
  return action.taskId > 0 ? t('system.offline.summary.taskNumber', { id: action.taskId }) : t('system.offline.summary.newTask')
}

const FIELD_NAMES: Record<string, TranslationKey> = {
  title: 'system.offline.fields.title',
  description: 'system.offline.fields.description',
  due_date: 'system.offline.fields.dueDate',
  start_date: 'system.offline.fields.startDate',
  end_date: 'system.offline.fields.endDate',
  priority: 'system.offline.fields.priority',
  project_id: 'system.offline.fields.project',
  repeat_after: 'system.offline.fields.repeat',
  repeat_mode: 'system.offline.fields.repeat',
  reminders: 'system.offline.fields.reminders',
  hex_color: 'system.offline.fields.color',
  percent_done: 'system.offline.fields.progress',
  is_favorite: 'system.offline.fields.favorite',
}

/** Who an assignee action names: `@username`, else the user's id. */
function userLabel(action: { username?: string; userId: number }): string {
  return action.username ? `@${action.username}` : t('system.offline.summary.userNumber', { id: action.userId })
}

/** One line for the pending / failed lists, in the language shown. `titles` comes from `pendingCreateTitles`. */
export function describeAction(action: QueuedAction, titles: ReadonlyMap<number, string> = new Map()): string {
  const name = taskLabel(action, titles)
  switch (action.type) {
    case 'create':
      return action.done ? t('system.offline.summary.createCompleted', { name }) : t('system.offline.summary.create', { name })
    case 'delete':
      return t('system.offline.summary.delete', { name })
    case 'add-label':
      return t('system.offline.summary.addLabel', { label: quoted(action.labelTitle) || `#${action.labelId ?? '?'}`, name })
    case 'remove-label':
      return t('system.offline.summary.removeLabel', { label: action.labelId, name })
    case 'upload-attachment':
      return t('system.offline.summary.attach', { file: quoted(action.name) || t('system.offline.summary.aFile'), name })
    case 'add-assignee':
      return t('system.offline.summary.assign', { user: userLabel(action), name })
    case 'remove-assignee':
      return t('system.offline.summary.unassign', { user: userLabel(action), name })
    case 'add-relation':
      // A subtask relation is written on the parent (cross-app semantics 24).
      return action.kind === 'subtask' ? t('system.offline.summary.addSubtask', { name }) : t('system.offline.summary.setBlockedBy', { name })
    case 'remove-relation':
      return action.kind === 'subtask' ? t('system.offline.summary.removeSubtask', { name }) : t('system.offline.summary.removeBlockedBy', { name })
    case 'create-comment':
      return t('system.offline.summary.comment', { name })
    case 'update-comment':
      return t('system.offline.summary.editComment', { name })
    case 'delete-comment':
      return t('system.offline.summary.deleteComment', { name })
    case 'update': {
      const keys = Object.keys(action.patch)
      if (keys.length === 1 && keys[0] === 'done') {
        return action.patch.done === true ? t('system.offline.summary.complete', { name }) : t('system.offline.summary.reopen', { name })
      }
      if (keys.length === 1 && keys[0] === 'due_date') {
        return action.patch.due_date === null ? t('system.offline.summary.removeDue', { name }) : t('system.offline.summary.setDue', { name })
      }
      const fields = [...new Set(keys.map((k) => (FIELD_NAMES[k] ? t(FIELD_NAMES[k]) : k)))]
      return fields.length
        ? t('system.offline.summary.updateFields', { name, fields: fields.join(', ') })
        : t('system.offline.summary.update', { name })
    }
  }
}
