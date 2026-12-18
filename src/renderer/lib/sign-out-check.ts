import { t } from '../../shared/i18n'
import type { AppConfig, CustomListSyncStatus } from './vikunja-types'
import type { OfflineQueueResult, OfflineQueueSnapshot, OfflineReplayEvent } from '../../shared/offline-queue-types'

/**
 * What signing out would leave behind. Queued task changes stay on this device: they carry the
 * account they were made for and are sent when that account signs in again. Custom-list edits
 * that have not reached the server are dropped with the rest of the account's data.
 */
export interface UnsyncedWork {
  queuedChanges: number
  customListsUnsynced: boolean
  /** Synced settings (the Inbox, the task order, location reminders) that have not reached the server. */
  preferencesUnsynced?: boolean
}

/** The sign-out confirmation text, or null when nothing would be left behind. */
export function signOutWarning(work: UnsyncedWork): string | null {
  const lines: string[] = []
  if (work.customListsUnsynced) {
    lines.push(t('sync.signOut.listsUnsynced'))
  }
  if (work.preferencesUnsynced) {
    lines.push(t('sync.signOut.settingsUnsynced'))
  }
  if (work.queuedChanges > 0) {
    lines.push(t('sync.signOut.queued', { count: work.queuedChanges }))
  }
  if (lines.length === 0) return null
  return [...lines, t('sync.signOut.confirm')].join('\n\n')
}

export interface SignOutCheckDeps {
  syncCustomLists(): Promise<CustomListSyncStatus>
  /** The synced preferences get the same last chance (optional for callers that predate them). */
  syncSyncedPrefs?(): Promise<CustomListSyncStatus>
  replayNow(): Promise<OfflineQueueResult<OfflineReplayEvent | null>>
  snapshot(): Promise<OfflineQueueResult<OfflineQueueSnapshot>>
  getConfig(): Promise<AppConfig | null>
  /** How long each last-chance send may take before the check goes on without it. */
  timeoutMs?: number
}

function settleWithin<T>(promise: Promise<T>, ms: number): Promise<T | undefined> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<undefined>((resolve) => { timer = setTimeout(() => resolve(undefined), ms) })
  return Promise.race([promise.catch(() => undefined), timeout]).finally(() => clearTimeout(timer))
}

/**
 * Give custom lists and the offline queue one last chance to reach the server, then report what
 * is still only on this device. Never throws: a check that cannot run reports nothing.
 */
export async function checkUnsyncedWork(deps: SignOutCheckDeps): Promise<UnsyncedWork> {
  const timeoutMs = deps.timeoutMs ?? 8000
  await Promise.all([
    settleWithin(deps.syncCustomLists(), timeoutMs),
    ...(deps.syncSyncedPrefs ? [settleWithin(deps.syncSyncedPrefs(), timeoutMs)] : []),
    settleWithin(deps.replayNow(), timeoutMs),
  ])
  const [snapshot, config] = await Promise.all([
    deps.snapshot().catch(() => undefined),
    deps.getConfig().catch(() => null),
  ])
  return {
    queuedChanges: snapshot?.success ? snapshot.data.pending.length : 0,
    // Standalone lists are local by design and survive a sign-out from standalone mode.
    customListsUnsynced: !!config && !config.standalone_mode && !!config.vikunja_url && !!config.custom_lists_sync?.dirty,
    // Only named when there is something to say, like the warning line it adds.
    ...(!!config && !config.standalone_mode && !!config.vikunja_url && config.synced_prefs_sync?.dirty ? { preferencesUnsynced: true } : {}),
  }
}
