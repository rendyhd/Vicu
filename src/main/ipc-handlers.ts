import { getProLedger, mutateProLedger, syncProLedger } from './pro-ledger-service'
import { shell, dialog, app, nativeTheme, nativeImage, clipboard as electronClipboard, ClipboardItem as ElectronClipboardItem } from 'electron'
import { currentWorkMode, currentWorkScope } from './work-scope-service'
import { topLevelCategoryLookup } from '../shared/project-categories'
import { standaloneProjectIds, standaloneProjectKey } from '../shared/standalone-projects'
import { isProEnabled } from '../shared/pro/settings'
import { t } from '../shared/i18n'
import { quickPromiseValue } from '../shared/pro/quick-promise'
import { personLabelIds } from '../shared/pro/prefs'
import { recordValue } from '../shared/pro/ledger'
import { handleTrusted } from './secure-ipc'
import { tokenForConnectionTest } from './connection-test-token'
import { isDeepLinkAllowed, safeExternalUrl } from './web-security-policy'
import { markFromInternet } from './attachment-origin'
import { readUploadAnswer } from '../shared/attachment-upload'
import { isRiskyAttachment, sanitizeAttachmentFileName } from './attachment-safety'
import { ensureAttachmentTempDir } from './attachment-temp'
import { saveAttachment } from './attachment-save'
import * as fs from 'fs'
import * as path from 'path'
import { fetchTasks, createTask, updateTask, fetchTaskById, testConnection, fetchProjectViews, fetchViewTasks, uploadTaskAttachment, checkUploadSize as checkSize, downloadTaskAttachment } from './api-client'
import { loadFileForUpload } from './upload-file'
import { PickedFiles } from './picked-files'
import { getLaunchOnStartupSupport } from './launch-on-startup'
import { startupEnv } from './startup-env'
import { announceDateFormatIfChanged, dateFormatForWindow } from './date-format'
import { applyLanguage, languageForWindow } from './i18n'
import {
  applyConfigPatch,
  applyConnectionFields,
  connectionKeysIn,
  isConnectionFields,
  loadConfig,
  saveConfig,
  type AppConfig,
  type ConnectionFields,
} from './config'
import { directoryFromSelectedFile, resolveDialogDefaultPath } from './dialog-path'
import { syncCustomLists } from './custom-list-service'
import { getSyncedPrefs, inboxChosenAtSetup, readSetupPreferences, setSyncedPreference } from './synced-preferences'
import { repeatServices } from './repeat-rule-store'
import { readRepeatPattern, repeatPatternKey } from '../shared/repeat-pattern'
import { ANYTIME_EXCLUDE_DATED_KEY, locationReminderKey, readAnytimeExcludeDated, readLocationReminderPref, readSyncedPlaces } from '../shared/synced-prefs'
import { quickEntryLocationReminder } from './quick-entry/location-reminder'

import { hasVicuMetadataMarker } from './custom-list-protocol'
import { discoverProviders, discoverAuthMethods } from './auth/oidc-discovery'
import { fetchCurrentUser } from './auth/user-info'
import { WEEK_START_KEY, readWeekStart } from '../shared/week-start'
import { WHEN_TIMES_KEY, readTimes } from '../shared/when-choices'
import { authManager } from './auth/auth-manager'
import { OidcPasskeyUnavailableError, OidcTotpRequiredError } from './auth/oidc-login'
import { cancelBrowserLogin } from './auth/oidc-browser-login'
import { BrowserSignInCancelledError } from './auth/loopback-callback'
import { buildViewerFilterParams } from './quick-entry/filter-builder'
import { invalidateProjectCounts } from './project-counts-service'
import { dueToday } from '../shared/due-dates'
import { withDueChangeRules } from '../shared/time-blocks'
import { COLLAB_SIGNALS_PARAM, KEEP_NESTED_SUBTASKS_PARAM } from './api-v2'
import { hasCollaborationCondition, hasReminderCondition, needsCommentSignals, type CustomListContext } from '../shared/custom-list-filter'
import { fetchPositionSortedTasks } from './quick-entry/position-sort'
import { activeProjects, projectListViewIds, viewerCollab } from './quick-entry/viewer-caches'
import { cachedFallback } from './quick-entry/fetch-fallback'
import { resolveViewerFilter, selectQuickViewTasks } from './quick-entry/viewer-filter'
import {
  hideQuickEntry,
  hideQuickView,
  setQuickEntryHeight,
  setViewerHeight,
  getMainWindow,
  getQuickEntryWindow,
  getQuickViewWindow,
  applyQuickEntrySettings,
  getLastShortcutStatus,
} from './quick-entry-state'
import { getAPIToken, getOidcSignInMode, getProviderKey, getSecretStorageStatus, storeAPIToken, API_TOKEN_NO_EXPIRY } from './auth/token-store'
import { setTaskBadge, clearTaskBadge, openBadgeNotificationSettings } from './badge'
import { resolveShownObsidianLink, testObsidianConnection } from './obsidian-client'
import { isRegistered, registerHosts } from './browser-host-registration'
import { checkForUpdates, getCachedUpdateStatus } from './update-checker'
import { installFormOf, type AboutInfo } from '../shared/about-details'
import {
  pickAndCopySoundFile,
  resetSoundToDefault,
  readSoundBytes,
  getSoundInfo,
} from './sound'

import { printHtml } from './print'
import { uploadStandaloneTasks } from './standalone-upload'
import { getOfflineQueue, knownUserIdFor, rememberKnownUser } from './offline/service'
import { registerOfflineQueueIpc } from './offline/ipc'
import { registerCollaborationIpc } from './collab-ipc'
import { registerPortableHandlers } from './handlers/portable'
import { registerVoiceIpc } from './voice/service'
import { forgetAiAccountData, registerAiIpc } from './ai/ipc'
import { registerCalendarIpc } from './calendar/service'
import { accountChanged, refreshKnownUser, replayPendingActions } from './sync'
import { claimAccountData } from './known-user'
import {
  createFromQuickEntry,
  quickEntryTaskPayload,
  withWorkLabel,
  queueQuickEntryFollowUps,
  quickViewComplete,
  quickViewPatch,
  quickViewReopen,
  type QuickActionDeps,
} from './offline/quick-actions'
import { taskWrites, writeTask } from './offline/task-writes'
import {
  setCachedTasks,
  getCachedTasks,
  isAuthError,
  addStandaloneTask,
  getStandaloneTasks,
  getAllStandaloneTasks,
  markStandaloneTaskDone,
  markStandaloneTaskUndone,
  scheduleStandaloneTaskToday,
  removeStandaloneTaskDueDate,
  updateStandaloneTask,
  clearStandaloneTasks,
  removeStandaloneTask,
} from './cache'

/** A write that got through, or joined a waiting queue, asks for a replay; bursts of them ask once. */
const REPLAY_REQUEST_MIN_INTERVAL_MS = 5_000
let lastReplayRequestAt = 0
function requestReplay(): void {
  const now = Date.now()
  if (now - lastReplayRequestAt < REPLAY_REQUEST_MIN_INTERVAL_MS) return
  lastReplayRequestAt = now
  void replayPendingActions()
}

/** What the Quick Entry / Quick View handlers need: the queue, the API client and a way to refresh the main window. */
function quickActionDeps(): QuickActionDeps {
  return {
    queue: getOfflineQueue(),
    api: { createTask, updateTask, fetchTaskById, ...repeatServices },
    notifyMainWindow: () => {
      // Every Quick Entry create and Quick View completion or reopening ends here on success, and
      // each one moves a project's counts; the project is not known at this level.
      invalidateProjectCounts()
      notifyMainWindow()
    },
    requestReplay,
  }
}

/** Every change to an existing task goes through the write gate (see offline/task-writes.ts). */
function taskWriteDeps() {
  return { queue: getOfflineQueue(), requestReplay }
}

/** What work is on this account right now, from the cached project list (never a request per task). */
async function currentScopeFor(config: AppConfig) {
  const projects = (await activeProjects.list(config.vikunja_url)) ?? []
  return currentWorkScope(getSyncedPrefs().values, projects, config.inbox_project_id)
}

// Config keys that only record UI state. Changing just these needs no badge refresh,
// Quick View refresh or custom list sync.
const QUIET_PATCH_KEYS: ReadonlySet<string> = new Set([
  'sidebar_width',
  'sidebar_collapsed_projects',
  'sidebar_collapsed_categories',
  'sidebar_hidden_lists',
  'sidebar_order',
  'sidebar_pro_collapsed',
  'sidebar_collapsed_blocks',
  'sidebar_hidden',
  'window_bounds',
  'last_used_project_id',
  'last_used_label_id',
  'last_file_dialog_directory',
  'update_check_dismissed_version',
  'update_check_enabled',
  'quick_entry_position',
  'quick_view_position',
])

// Shared tail of every renderer-driven config write: keep the API token out of
// config.json, save, then (unless `announce` is false) tell the rest of the app.
function persistConfig(config: AppConfig, announce = true): void {
  // The API token goes to the token store (encrypted when the OS allows it), not config.json
  if (config.auth_method === 'api_token' && config.api_token) {
    storeAPIToken(config.api_token, API_TOKEN_NO_EXPIRY)
    config.api_token = ''
  }
  saveConfig(config)
  // The clock choice changes how every window phrases dates.
  announceDateFormatIfChanged(config)
  // So does the language, for the windows, the menus and the tray.
  void applyLanguage(config)
  // Sync native theme when config changes
  if (config.theme) {
    nativeTheme.themeSource = config.theme === 'system' ? 'system' : config.theme
  }
  if (!announce) return
  // If the task badge was just turned off, clear it right away so the
  // dock/taskbar icon updates without waiting for the renderer to push.
  if (config.show_today_overdue_badge !== true) {
    clearTaskBadge()
  }
  // Tell the Quick View renderer to drop its 30s task cache so the next
  // show reflects the updated viewer_filter instead of stale data.
  const viewerWindow = getQuickViewWindow()
  if (viewerWindow && !viewerWindow.isDestroyed()) {
    viewerWindow.webContents.send('viewer-config-changed')
  }
  if (config.custom_lists?.length || config.custom_lists_sync?.dirty) void syncCustomLists()
}

/**
 * Before a new connection of the same server is saved: who signs in with it. When it is another
 * user than the one the account data belongs to, that data is cleared (`claimAccountData`). Best
 * effort: when the user cannot be read now, the check runs when the user is learnt.
 */
async function claimAccountDataFor(connection: ConnectionFields): Promise<void> {
  const current = loadConfig()
  const url = connection.vikunja_url.replace(/\/+$/, '')
  if (!url || !current?.account_owner || current.vikunja_url.replace(/\/+$/, '') !== url) return
  const token = connection.auth_method === 'api_token'
    ? (connection.api_token || getAPIToken())
    : authManager.getTokenSync()
  if (!token) return
  const user = await fetchCurrentUser(url, token).catch(() => null)
  if (user) claimAccountData(url, user.id)
}

export function registerIpcHandlers(): void {
  registerOfflineQueueIpc()
  // The handlers that need nothing from Electron or Node (handlers/portable.ts, collab-ipc.ts).
  registerPortableHandlers(handleTrusted, { taskWriteDeps, notifyViewerSync, notifyMainWindow })
  registerCollaborationIpc(handleTrusted, {
    taskWriteDeps,
    notifyViewerSync,
    currentUserId: () => {
      const config = loadConfig()
      return config?.vikunja_url ? knownUserIdFor(config.vikunja_url) : undefined
    },
  })
  registerVoiceIpc()
  registerAiIpc()
  registerCalendarIpc()

  // Print
  handleTrusted('print-html', (_event, html: string) => printHtml(html))

  // Config
  handleTrusted('get-config', () => {
    return loadConfig()
  })

  // The locale and clock for dates; all three windows ask when they load and listen for changes.
  handleTrusted('get-date-format', () => dateFormatForWindow())

  // The language in use (src/main/i18n.ts); all three windows ask when they load and listen for changes.
  handleTrusted('get-language', () => languageForWindow())

  // The renderer never saves a whole config: its copy can be stale (main changes window bounds,
  // sidebar width, popup positions... on its own). Preferences go through save-config-patch and
  // setup/login/disconnect through save-connection-config.

  // Preference changes: only the keys in the patch change, merged into the config as it
  // is now, so fields main changes on its own (window bounds, popup positions, last
  // dialog directory...) are never reverted by a stale renderer snapshot.
  handleTrusted('save-config-patch', (_event, patch: unknown) => {
    // i18n-ignore: argument check the app's own UI cannot trigger
    if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw new Error('Invalid config patch')
    // Which account the app is signed in to changes only through save-connection-config: it drops
    // the previous account's cached data and queued changes. A patch that slipped a connection key
    // in would switch accounts without that, so the whole patch is refused.
    const connectionKeys = connectionKeysIn(patch)
    if (connectionKeys.length > 0) {
      throw new Error(`Connection settings (${connectionKeys.join(', ')}) are saved with save-connection-config, not a config patch`)
    }
    const latest = loadConfig()
    if (!latest) return
    const keys = Object.keys(patch)
    const next = applyConfigPatch(latest, patch as Record<string, unknown>)
    persistConfig(next, !keys.every((k) => QUIET_PATCH_KEYS.has(k)))
    // The Inbox is a synced setting (cross-app semantics 11.4): a choice made here reaches every
    // device. config.inbox_project_id stays the local cache every reader uses.
    if ('inbox_project_id' in patch && next.inbox_project_id > 0 && next.inbox_project_id !== latest.inbox_project_id && !next.standalone_mode && next.vikunja_url) {
      setSyncedPreference('inbox_project_id', next.inbox_project_id)
    }
    // Pro was just turned on: read the account's ledger.
    if (next.pro_enabled && !latest.pro_enabled) void syncProLedger()
  })

  // Setup, OIDC/password login and disconnect: only the connection fields change, every
  // preference is kept (see applyConnectionFields).
  handleTrusted('save-connection-config', async (_event, connection: unknown) => {
    // i18n-ignore: argument check the app's own UI cannot trigger
    if (!isConnectionFields(connection)) throw new Error('Invalid connection settings')
    // Another user of the same server: their data goes before the connection (and setup's Inbox
    // choice) is applied, so the choice is kept. Offline, the check runs when the user is learnt.
    await claimAccountDataFor(connection)
    persistConfig(applyConnectionFields(loadConfig(), connection))
    // A different server or user: changes queued for the previous account must not follow.
    accountChanged()
    void replayPendingActions()
    // Setup's Inbox answer is written as the synced entry unless it is the one setup just read.
    if (connection.vikunja_url && connection.inbox_project_id) inboxChosenAtSetup(connection.vikunja_url, connection.inbox_project_id)
  })

  // A recap copied with both a plain text and an HTML version (cross-app semantics 21.8).
  handleTrusted('clipboard:write-rich', async (_event, text: unknown, html: unknown) => {
    // i18n-ignore: argument check the app's own UI cannot trigger
    if (typeof text !== 'string' || text.length > 1_000_000) throw new Error('Invalid text')
    if (typeof html === 'string' && html.length <= 2_000_000) {
      await electronClipboard.write([new ElectronClipboardItem({ 'text/plain': text, 'text/html': html })])
    } else {
      await electronClipboard.writeText(text)
    }
    return true
  })
  // An image attachment copied from the viewer: PNG or JPEG bytes (the window converts other
  // formats to PNG first), put on the clipboard as a picture.
  handleTrusted('clipboard:write-image', async (_event, bytes: unknown) => {
    if (!(bytes instanceof Uint8Array) || bytes.byteLength === 0 || bytes.byteLength > 100 * 1024 * 1024) {
      // i18n-ignore: argument check the app's own UI cannot trigger
      return { success: false, error: 'Invalid image' }
    }
    const image = nativeImage.createFromBuffer(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength))
    if (image.isEmpty()) return { success: false, error: t('system.clipboard.imageCannotBeCopied') }
    // The clipboard takes a picture as PNG; a JPEG is decoded and encoded again here.
    const png = new Blob([new Uint8Array(image.toPNG())],{ type: 'image/png' })
    await electronClipboard.write([new ElectronClipboardItem({ 'image/png': png })])
    return { success: true, data: undefined }
  })
  // Setup reads the account's synced Inbox before it asks for one (section 11.4). An API-token
  // setup passes its token (nothing is saved yet); a sign-in uses the session it just stored.
  handleTrusted('synced-prefs:read-for-setup', async (_event, url: unknown, token: unknown) => {
    if (typeof url !== 'string' || !url) return { inboxProjectId: null, defaultProjectId: null }
    // The saved token or session only goes to the server it was saved for, as in test-connection (S-14).
    const config = loadConfig()
    const typed = typeof token === 'string' ? token : ''
    let saved: string | null = null
    if (!typed.trim() && config?.vikunja_url) {
      if (config.auth_method === 'api_token') saved = getAPIToken() || config.api_token || null
      else saved = authManager.getTokenSync() ?? (await authManager.getToken().catch(() => '')) ?? null
    }
    return readSetupPreferences(url, tokenForConnectionTest(url, typed, config?.vikunja_url ?? '', saved))
  })

  handleTrusted('open-badge-notification-settings', () => openBadgeNotificationSettings())

  handleTrusted('set-task-badge', (_event, count: number, dataUrl: string | null) => {
    const cfg = loadConfig()
    if (cfg?.show_today_overdue_badge === true) {
      setTaskBadge(typeof count === 'number' ? count : 0, dataUrl ?? null)
    } else {
      clearTaskBadge()
    }
  })

  // Connection test
  handleTrusted('test-connection', (_event, url: string, token: string) => {
    const config = loadConfig()
    const saved = config?.auth_method === 'api_token' ? (getAPIToken() || config.api_token) : null
    return testConnection(url, tokenForConnectionTest(url, token, config?.vikunja_url ?? '', saved))
  })

  // Auth
  handleTrusted('auth:discover-oidc', (_event, url: string) => {
    return discoverProviders(url)
  })

  const oidcLoginResult = async (signIn: () => Promise<void>) => {
    try {
      await signIn()
      accountChanged()
      // Signing in again is what a replay that paused on an expired session was waiting for.
      void replayPendingActions()
      return { success: true }
    } catch (err: unknown) {
      return {
        success: false,
        error: err instanceof Error ? err.message : t('system.auth.loginFailed'),
        ...(err instanceof OidcTotpRequiredError ? { totpRequired: true } : {}),
        ...(err instanceof OidcPasskeyUnavailableError ? { passkeyUnavailable: true } : {}),
        ...(err instanceof BrowserSignInCancelledError ? { cancelled: true } : {}),
      }
    }
  }

  handleTrusted('auth:login-oidc', (_event, url: string, providerKey: string, totpPasscode?: string) =>
    oidcLoginResult(() => authManager.login(url, providerKey, totpPasscode)))

  handleTrusted('auth:login-oidc-browser', (_event, url: string, providerKey: string, totpPasscode?: string) =>
    oidcLoginResult(() => authManager.loginInBrowser(url, providerKey, totpPasscode)))

  handleTrusted('auth:cancel-oidc-browser', () => {
    cancelBrowserLogin()
  })

  handleTrusted('auth:oidc-sign-in', () => ({ mode: getOidcSignInMode(), providerKey: getProviderKey() }))

  // Only the web version's sign-in leaves the page and comes back (src/web/session.ts).
  handleTrusted('auth:pending-sign-in', () => null)

  handleTrusted('auth:discover-methods', (_event, url: string) => {
    return discoverAuthMethods(url)
  })

  handleTrusted('auth:login-password', async (_event, url: string, username: string, password: string, totpPasscode?: string) => {
    const result = await authManager.loginPassword(url, username, password, totpPasscode)
    if (result.success) {
      accountChanged()
      void replayPendingActions()
    }
    return result
  })

  handleTrusted('auth:get-user', async () => {
    const config = loadConfig()
    if (!config?.vikunja_url) return null
    const token = config.auth_method === 'api_token'
      ? (getAPIToken() || config.api_token)
      : authManager.getTokenSync()
    if (!token) return null
    const user = await fetchCurrentUser(config.vikunja_url, token)
    if (user) rememberKnownUser(config.vikunja_url, user.id)
    return user
  })

  handleTrusted('auth:check', async () => {
    const config = loadConfig()
    if (!config || !config.vikunja_url) {
      return { status: 'unconfigured' as const }
    }

    if (config.auth_method === 'api_token') {
      const hasToken = !!(getAPIToken() || config.api_token)
      return { status: hasToken ? 'authenticated' as const : 'unconfigured' as const }
    }

    // OIDC / password: try sync first, then async recovery
    const syncToken = authManager.getTokenSync()
    if (syncToken) {
      return { status: 'authenticated' as const }
    }

    // Sync check failed — try async recovery
    try {
      await authManager.getToken()
      return { status: 'authenticated' as const }
    } catch {
      return {
        status: 'reauth-needed' as const,
        authMethod: config.auth_method,
        vikunjaUrl: config.vikunja_url,
        lastUsername: config.last_username,
      }
    }
  })

  handleTrusted('auth:logout', async () => {
    await authManager.logout()
    accountChanged()
    // The assistant's conversations and kept transcripts hold this account's tasks; its device
    // settings and key stay (docs/ai-assistant-v1.md section 7.2).
    await forgetAiAccountData()
  })

  // --- Quick Entry IPC ---
  handleTrusted('qe:save-task', async (_event, title: string, description: string | null, dueDate: string | null, projectId: number | null, priority?: number, repeatAfter?: number, repeatMode?: number, extras?: { labels?: unknown; images?: unknown; location?: unknown; pattern?: unknown; block?: { start_date: string; end_date: string } | null }) => {
    const config = loadConfig()
    if (!config) return { success: false, error: t('system.sync.configNotLoaded') }

    // Standalone mode: store locally
    if (config.standalone_mode) {
      const task = addStandaloneTask(title, description, dueDate)
      notifyViewerSync()
      return { success: true, task, data: task }
    }

    const targetProjectId = projectId || config.quick_entry_default_project_id || config.inbox_project_id
    const taskPayload = quickEntryTaskPayload({ title, description, dueDate, block: extras?.block, priority, repeatAfter, repeatMode }, config)

    // The create is queued with everything the user set when the server cannot be reached; see
    // createFromQuickEntry for what may be queued and why.
    // Work mode (contract 22.6): a task that would not be work gets the work label, like a typed one.
    let queuedExtras = extras
    let workLabel: number | null = null
    if (currentWorkMode(config) === 'work') {
      const withLabel = withWorkLabel(extras?.labels, targetProjectId, await currentScopeFor(config), 'work')
      if (withLabel.added !== null) {
        workLabel = withLabel.added
        queuedExtras = { ...extras, labels: withLabel.labels }
      }
    }
    const created = await createFromQuickEntry(quickActionDeps(), targetProjectId, taskPayload, queuedExtras)
    // The window applies the label after an online create, with the labels it typed.
    const result = workLabel !== null ? { ...created, workLabel } : created
    // "every last working day" (contract 27): kept under the server id, or the temporary one offline.
    const pattern = readRepeatPattern(extras?.pattern)
    const createdId = 'tempId' in created ? created.tempId : 'data' in created ? (created.data as { id?: unknown } | null)?.id : undefined
    if (created.success && pattern && typeof createdId === 'number') setSyncedPreference(repeatPatternKey(createdId), pattern)
    if (result.success && !('cached' in result)) {
      notifyViewerSync()
      // "When I get home" for a saved place: the reminder goes on the server id (contract 5.3).
      const reminder = quickEntryLocationReminder(('data' in result ? result.data as { id?: unknown } | undefined : undefined)?.id, extras?.location)
      if (reminder) setSyncedPreference(reminder.key, reminder.value)
    }
    return result
  })

  // The places saved on a phone, by name, for "when I get home" in Quick Entry.
  handleTrusted('qe:get-places', () => readSyncedPlaces(getSyncedPrefs().values))

  // Pro's people for `$` and `Jan:` in Quick Entry (5.5): the person labels and their aliases;
  // none while the promises layer is off. The window has the labels' titles.
  handleTrusted('qe:get-people', () => {
    const config = loadConfig()
    if (!isProEnabled(config, 'promises') || config?.standalone_mode) return []
    const ledger = getProLedger().ledger
    return [...personLabelIds(getSyncedPrefs().values)].map((id) => ({ id, aliases: recordValue(ledger.people, id)?.aliases ?? [] }))
  })
  // The promise a Quick Entry capture names (21.6), once the task has an id (a temporary one
  // offline: the ledger is remapped when the create replays).
  handleTrusted('qe:add-promise', (_event, taskId: unknown, person: unknown, mine: unknown, extra: unknown) => {
    const config = loadConfig()
    if (!isProEnabled(config, 'promises') || config?.standalone_mode) return false
    if (typeof taskId !== 'number' || !Number.isInteger(taskId) || taskId === 0) return false
    // Who it was promised to and the check day (5.5) come along when the text named them.
    const value = quickPromiseValue(person, mine, extra)
    if (!value) return false
    mutateProLedger([{ op: 'set', collection: 'promises', id: String(taskId), value }])
    return true
  })

  handleTrusted('qe:close-window', () => {
    hideQuickEntry()
  })

  // Pro (plan 7.1.9): an import pasted in Quick Entry opens its review in the main window.
  handleTrusted('qe:open-import', (_event, text: unknown) => {
    if (typeof text !== 'string' || !text.trim() || !isProEnabled(loadConfig(), 'promises')) return false
    const win = getMainWindow()
    if (!win || win.isDestroyed()) return false
    if (win.isMinimized()) win.restore()
    win.show()
    win.focus()
    win.webContents.send('pro:open-import', text)
    hideQuickEntry()
    return true
  })

  handleTrusted('qe:get-config', () => {
    const config = loadConfig()
    if (!config) return null
    return {
      vikunja_url: config.vikunja_url,
      quick_entry_default_project_id: config.quick_entry_default_project_id || config.inbox_project_id,
      inbox_project_id: config.inbox_project_id,
      exclamation_today: config.exclamation_today,
      secondary_projects: config.secondary_projects || [],
      project_cycle_modifier: config.project_cycle_modifier || 'ctrl',
      standalone_mode: config.standalone_mode === true,
      nlp_enabled: config.nlp_enabled,
      nlp_syntax_mode: config.nlp_syntax_mode,
      pro_import: isProEnabled(config, 'promises'),
      week_start: readWeekStart(getSyncedPrefs().values[WEEK_START_KEY]),
      when_times: readTimes(getSyncedPrefs().values[WHEN_TIMES_KEY]),
    }
  })

  handleTrusted('qe:get-pending-count', () => {
    return getOfflineQueue().counts().pending
  })

  // Pending and failed changes, for the indicator under the input.
  handleTrusted('qe:get-queue-counts', () => getOfflineQueue().counts())

  // The create reached the server but a label or upload call after it hit a network or server
  // problem: the window sends what failed and it is queued for replay.
  handleTrusted('qe:queue-follow-ups', async (_event, taskId: unknown, extras: unknown, title?: unknown) => {
    const result = await queueQuickEntryFollowUps(
      getOfflineQueue(),
      typeof taskId === 'number' ? taskId : 0,
      extras && typeof extras === 'object' ? (extras as { labels?: unknown; images?: unknown }) : {},
      typeof title === 'string' ? title : undefined,
    )
    if (result.success && result.labels + result.images > 0) void replayPendingActions()
    return result
  })

  // --- Quick View IPC ---
  handleTrusted('qv:fetch-tasks', async () => {
    const config = loadConfig()
    if (!config) return { success: false, error: t('system.sync.configNotLoaded') }

    // Standalone mode: read from local store
    if (config.standalone_mode) {
      const tasks = getStandaloneTasks(
        config.viewer_filter?.sort_by || 'due_date',
        config.viewer_filter?.order_by || 'asc',
      )
      return { success: true, tasks, standalone: true }
    }

    if (!config.viewer_filter) return { success: false, error: t('system.quickView.noFilter') }

    // Remembered for 30 s: a refresh no longer reads every page of the project list (D-IPC-6).
    const activeProjectIds = await activeProjects.get(config.vikunja_url)

    // A viewer that points at a custom list takes that list's conditions. The server query is a
    // superset; the exact rule is applied below with the same evaluator as the main window.
    const resolved = resolveViewerFilter(config.viewer_filter, config.custom_lists)
    const { filter: effectiveFilter, fromCustomList } = resolved
    const now = new Date()
    const filterParams = {
      ...buildViewerFilterParams(effectiveFilter, now),
      // A custom list filters before hiding nested subtasks, so a matching subtask whose
      // parent does not match is still shown (cross-app semantics v1, section 3.2).
      ...(fromCustomList ? { [KEEP_NESTED_SUBTASKS_PARAM]: true } : {}),
      // A list that looks at comments needs the counts and the unread flag (section 3.3).
      ...(fromCustomList && needsCommentSignals(effectiveFilter) ? { [COLLAB_SIGNALS_PARAM]: true } : {}),
    } as unknown as Record<string, unknown>

    // Position sort needs special handling via project views
    let result: Awaited<ReturnType<typeof fetchTasks>>
    if (effectiveFilter.sort_by === 'position') {
      // Only an include list names the projects to read; an exclude list, subproject expansion or
      // category filter cannot be scoped to the listed project ids alone.
      const listedProjectIds =
        effectiveFilter.project_filter_mode === 'exclude'
        || effectiveFilter.include_subprojects === true
        || (effectiveFilter.category_ids?.length ?? 0) > 0
          ? []
          : effectiveFilter.project_ids
      const projectIds = activeProjectIds
        ? listedProjectIds.filter(projectId => activeProjectIds.has(projectId))
        : listedProjectIds
      if (projectIds && projectIds.length > 0) {
        result = await fetchPositionSortedTasks(projectIds, filterParams, {
          fetchViews: fetchProjectViews,
          fetchViewTasks,
        }, { viewCache: projectListViewIds })
      } else if (fromCustomList) {
        // A custom list may sort by position without naming projects (all of them, or all but
        // some). The tasks endpoint refuses that sort, so the tasks come in their default order
        // and selectQuickViewTasks sorts them, like the main window does.
        result = await fetchTasks({ ...filterParams, sort_by: 'updated', order_by: 'desc' })
      } else {
        return { success: false, error: t('system.quickView.positionNeedsProjects') }
      }
    } else {
      result = await fetchTasks(filterParams)
    }

    if (result.success) {
      const fetched = (result.data ?? []) as Array<{ project_id: number; done?: boolean; due_date?: string | null; priority?: number; labels?: Array<{ id: number }> | null; assignees?: Array<{ id: number }> | null; comment_count?: number; is_unread?: boolean; description?: string; position?: number; created?: string; updated?: string; done_at?: string; title?: string }>
      // Who you are and which projects are shared, only for a list that asks (section 3.3).
      let context: CustomListContext | undefined
      if (fromCustomList && hasCollaborationCondition(effectiveFilter)) {
        await refreshKnownUser()
        const me = knownUserIdFor(config.vikunja_url) ?? null
        context = await viewerCollab.contextFor(config.vikunja_url, me, fetched.map((task) => task.project_id))
      }
      // A list that asks for reminders also counts location reminders (section 3.2, 11.7).
      if (fromCustomList && hasReminderCondition(effectiveFilter)) {
        const prefs = getSyncedPrefs().values
        context = {
          ...context,
          hasLocationReminder: (taskId) => readLocationReminderPref(prefs[locationReminderKey(taskId)]) !== null,
        }
      }
      // Work and Personal (contract 22.4): the mode narrows the list after the viewer's own rules.
      const mode = currentWorkMode(config)
      const work = mode === 'all' ? undefined : { mode, scope: await currentScopeFor(config) }
      // Standalone lists (contract 25.3): hidden from Anytime and default custom lists.
      const projectsRaw = await activeProjects.list(config.vikunja_url)
      const needsProjectTree = fromCustomList && (
        (effectiveFilter.category_ids?.length ?? 0) > 0
        || ((effectiveFilter.project_ids?.length ?? 0) > 0 && effectiveFilter.include_subprojects === true)
      )
      if (projectsRaw === null && needsProjectTree) {
        return cachedFallback(t('errors.offline'), getCachedTasks()) ?? { success: false, error: t('errors.offline') }
      }
      const projectsList = projectsRaw ?? []
      const prefsValues = getSyncedPrefs().values
      const standaloneIds = standaloneProjectIds(projectsList, (id) => prefsValues[standaloneProjectKey(id)], config.inbox_project_id)
      context = {
        ...context,
        projects: projectsList,
        inboxProjectId: config.inbox_project_id,
        projectCategoryOf: topLevelCategoryLookup(prefsValues),
      }
      const tasks = selectQuickViewTasks(
        fetched,
        resolved,
        {
          now,
          context,
          work,
          standaloneProjectIds: standaloneIds,
          anytimeExcludeDated: readAnytimeExcludeDated(prefsValues[ANYTIME_EXCLUDE_DATED_KEY]),
          inboxProjectId: config.inbox_project_id,
          keep: (task) => !hasVicuMetadataMarker(task.description)
            && (!activeProjectIds || activeProjectIds.has(task.project_id)),
        },
      )
      setCachedTasks(tasks ?? [])
      return { success: true, tasks }
    }

    // API failed — serve the cached list when there is one; a non-retriable failure
    // is passed along so the popup shows the error as well.
    return cachedFallback(result.error, getCachedTasks()) ?? result
  })

  handleTrusted('qv:mark-task-done', async (_event, rawTaskId: number | string, taskData: Record<string, unknown>) => {
    const config = loadConfig()
    if (config?.standalone_mode) {
      const task = markStandaloneTaskDone(String(rawTaskId))
      return task ? { success: true, task } : { success: false, error: t('system.tasks.notFound') }
    }
    return quickViewComplete(quickActionDeps(), rawTaskId, taskData)
  })

  handleTrusted('qv:mark-task-undone', async (_event, rawTaskId: number | string, taskData: Record<string, unknown>) => {
    const config = loadConfig()
    if (config?.standalone_mode) {
      const task = markStandaloneTaskUndone(String(rawTaskId))
      return task ? { success: true, task } : { success: false, error: t('system.tasks.notFound') }
    }
    return quickViewReopen(quickActionDeps(), rawTaskId, taskData)
  })

  handleTrusted('qv:schedule-task-today', async (_event, rawTaskId: number | string, taskData: Record<string, unknown>) => {
    // Same date-only rule as every other "today" setter: local 23:59:59 (D-IPC-3).
    const dueDate = dueToday()

    const config = loadConfig()
    if (config?.standalone_mode) {
      const task = scheduleStandaloneTaskToday(String(rawTaskId))
      return task ? { success: true, task } : { success: false, error: t('system.tasks.notFound') }
    }
    return quickViewPatch(quickActionDeps(), rawTaskId, { due_date: dueDate }, taskData)
  })

  handleTrusted('qv:remove-due-date', async (_event, rawTaskId: number | string, taskData: Record<string, unknown>) => {
    const config = loadConfig()
    if (config?.standalone_mode) {
      const task = removeStandaloneTaskDueDate(String(rawTaskId))
      return task ? { success: true, task } : { success: false, error: t('system.tasks.notFound') }
    }
    // Clearing the date also removes a block on its day (contract section 16.3).
    return quickViewPatch(quickActionDeps(), rawTaskId, withDueChangeRules(taskData, { due_date: null }, new Date()), taskData)
  })

  handleTrusted('qv:update-task', async (_event, rawTaskId: number | string, patch: Record<string, unknown>, baseDescription?: unknown) => {
    const config = loadConfig()
    if (config?.standalone_mode) {
      const task = updateStandaloneTask(String(rawTaskId), patch)
      return task ? { success: true, task } : { success: false, error: t('system.tasks.notFound') }
    }
    // A notes edit carries the description the row was loaded with (description format, "Notes
    // changed in two places").
    return quickViewPatch(quickActionDeps(), rawTaskId, patch, undefined, typeof baseDescription === 'string' ? { baseDescription } : {})
  })

  handleTrusted('qv:open-task-in-browser', (_event, taskId: number) => {
    const config = loadConfig()
    if (!config || config.standalone_mode) return
    const url = `${config.vikunja_url}/tasks/${taskId}`
    if (url.startsWith('https://') || url.startsWith('http://')) {
      shell.openExternal(url)
    }
  })

  handleTrusted('qv:open-task-in-app', (_event, taskId: number) => {
    // Only a task that exists on the server has a row to open (a queued one has a temp id).
    if (!Number.isInteger(taskId) || taskId <= 0) return
    const win = getMainWindow()
    if (!win || win.isDestroyed()) return
    if (win.isMinimized()) win.restore()
    win.show()
    win.focus()
    win.webContents.send('navigate-to-task', taskId)
    hideQuickView()
  })

  handleTrusted('qv:close-window', () => {
    hideQuickView()
  })

  handleTrusted('qe:set-height', (_event, height: number) => {
    setQuickEntryHeight(height)
  })

  handleTrusted('qv:set-height', (_event, height: number) => {
    setViewerHeight(height)
  })

  handleTrusted('qv:get-pending-count', () => {
    return getOfflineQueue().counts().pending
  })

  handleTrusted('qv:get-queue-counts', () => getOfflineQueue().counts())

  handleTrusted('qv:get-config', () => {
    const config = loadConfig()
    if (!config) return null
    return {
      standalone_mode: config.standalone_mode === true,
      theme: config.theme,
    }
  })

  // --- Apply Quick Entry Settings (called from renderer settings page) ---
  handleTrusted('apply-quick-entry-settings', () => {
    return applyQuickEntrySettings()
  })

  // --- Global shortcut registration status ---
  // Returns the latest success/failure state of the Quick Entry / Quick View
  // globalShortcut.register() calls. The Settings view uses this to surface a
  // warning banner on platforms where registration can silently fail (notably
  // Wayland).
  handleTrusted('get-global-shortcut-status', () => {
    return getLastShortcutStatus()
  })

  // How the sign-in secrets are protected on this machine ('encrypted', 'obfuscated' or
  // 'plaintext'), so Settings can warn instead of implying they are always encrypted (D-AUTH-4).
  handleTrusted('get-secret-storage-status', () => getSecretStorageStatus())

  // Whether "Launch on startup" can be offered: always on Windows and macOS, on Linux only when the
  // executable (the AppImage file or the installed binary) is known (D-LNX-1).
  handleTrusted('get-launch-on-startup-support', () => getLaunchOnStartupSupport(startupEnv()))

  // --- Hotkey launcher command (Linux/Wayland escape hatch) ---
  // Returns the exact shell command a user should bind in their desktop
  // environment's keyboard settings to trigger Quick Entry / Quick View on
  // Wayland. All paths returned are absolute so the command works regardless
  // of the spawning process's working directory (GNOME/KDE custom-shortcut
  // spawners run with cwd = $HOME or /, not the project root).
  handleTrusted('get-hotkey-launcher-command', () => {
    const quote = (s: string) => (/[\s"']/.test(s) ? `"${s.replace(/"/g, '\\"')}"` : s)

    let base: string
    let kind: 'appimage' | 'packaged' | 'dev'
    const appImage = process.env.APPIMAGE
    if (appImage && appImage.length > 0) {
      // AppImage: a single self-contained executable, no app path arg needed.
      base = quote(appImage)
      kind = 'appimage'
    } else if (app.isPackaged) {
      // Other packaged Linux formats (snap, .deb, tarball, etc.).
      base = quote(process.execPath)
      kind = 'packaged'
    } else {
      // Dev mode: electron binary + absolute app path.
      const appPath = process.argv[1] ? path.resolve(process.argv[1]) : ''
      base = appPath ? `${quote(process.execPath)} ${quote(appPath)}` : quote(process.execPath)
      kind = 'dev'
    }

    return {
      quickEntry: `${base} --quick-entry`,
      quickView: `${base} --quick-view`,
      kind,
    }
  })

  // --- Standalone mode IPC ---
  handleTrusted('qe:get-standalone-task-count', () => {
    return getAllStandaloneTasks().length
  })

  // --- Attachments IPC ---
  handleTrusted('open-task-attachment', async (_event, taskId: number, attachmentId: number, fileName: string) => {
    if (!Number.isSafeInteger(taskId) || !Number.isSafeInteger(attachmentId)) {
      // i18n-ignore: argument check the app's own UI cannot trigger
      return { success: false, error: 'Invalid attachment' }
    }
    const result = await downloadTaskAttachment(taskId, attachmentId)
    if (!result.success) return result

    try {
      const tempDir = ensureAttachmentTempDir(app.getPath('temp'))
      const safeName = sanitizeAttachmentFileName(fileName, `attachment-${attachmentId}`)
      const filePath = path.join(tempDir, `${attachmentId}-${safeName}`)
      // Defense-in-depth: verify resolved path is inside tempDir
      const resolved = path.resolve(filePath)
      if (!resolved.startsWith(path.resolve(tempDir) + path.sep)) {
        // i18n-ignore: argument check the app's own UI cannot trigger
        return { success: false, error: 'Invalid attachment filename' }
      }
      fs.writeFileSync(filePath, result.data, { mode: 0o600 })
      // The copy came from the server: mark it so the system treats it as a download (S-3).
      await markFromInternet(filePath, loadConfig()?.vikunja_url)

      // Executables, scripts, shortcuts and macro documents are shown in the file manager
      // instead of being run: the mark above is not kept by every file system or honoured by every app.
      if (isRiskyAttachment(safeName)) {
        shell.showItemInFolder(filePath)
        return { success: true, data: undefined }
      }

      const openError = await shell.openPath(filePath)
      if (openError) return { success: false, error: openError }
      return { success: true, data: undefined }
    } catch (err: unknown) {
      return { success: false, error: err instanceof Error ? err.message : t('system.files.openFailed') }
    }
  })

  // "Save": the user picks where (starting in Downloads), then the file is downloaded there.
  handleTrusted('save-task-attachment', async (_event, taskId: number, attachmentId: number, fileName: string) => {
    if (!Number.isSafeInteger(taskId) || !Number.isSafeInteger(attachmentId)) {
      // i18n-ignore: argument check the app's own UI cannot trigger
      return { success: false, error: 'Invalid attachment' }
    }
    const win = getMainWindow()
    return saveAttachment(fileName, attachmentId, app.getPath('downloads'), {
      chooseFile: async (defaultPath) => {
        const options = { defaultPath, properties: ['createDirectory' as const, 'showOverwriteConfirmation' as const] }
        const choice = win ? await dialog.showSaveDialog(win, options) : await dialog.showSaveDialog(options)
        return choice.canceled || !choice.filePath ? null : choice.filePath
      },
      download: () => downloadTaskAttachment(taskId, attachmentId),
      writeFile: (filePath, data) => fs.promises.writeFile(filePath, data),
      markFile: (filePath) => markFromInternet(filePath, loadConfig()?.vikunja_url),
    })
  })

  // The attach dialog: the files picked, uploaded one after the other in this call (comments).
  handleTrusted('pick-and-upload-attachment', async (_event, taskId: number) => {
    const filePaths = await pickAttachmentPaths()
    if (filePaths.length === 0) {
      return { success: true, data: { count: 0, attachments: [] } }
    }

    let count = 0
    let lastError = ''
    const attachments: unknown[] = []
    // Files kept for later because the server could not be reached (issue 104).
    const queued: string[] = []
    for (const filePath of filePaths) {
      const sent = await uploadAttachmentFile(taskId, filePath)
      if (sent.kind === 'queued') queued.push(sent.name)
      else if (sent.kind === 'failed') lastError = sent.error
      else {
        attachments.push(...sent.attachments)
        count++
      }
    }
    if (count === 0 && queued.length === 0) {
      return { success: false, error: lastError || t('system.http.uploadFailed') }
    }
    if (count > 0) notifyViewerSync()
    return { success: true, data: { count, attachments, queued, ...(lastError ? { error: lastError } : {}) } }
  })

  // The attach dialog for the task's attachments: the files picked, each named by a token, so the
  // renderer can show each one uploading while it sends them with 'upload-picked-attachment'.
  handleTrusted('pick-attachment-files', async () => {
    const filePaths = await pickAttachmentPaths()
    return { success: true, data: await pickedFiles.remember(filePaths) }
  })

  handleTrusted('upload-picked-attachment', async (_event, taskId: number, token: string) => {
    // i18n-ignore: argument check the app's own UI cannot trigger
    if (!Number.isSafeInteger(taskId)) return { success: false, error: 'Invalid task' }
    const filePath = pickedFiles.take(token)
    if (!filePath) return { success: false, error: t('system.files.pickedFileGone') }
    const sent = await uploadAttachmentFile(taskId, filePath)
    if (sent.kind === 'failed') return { success: false, error: sent.error }
    if (sent.kind === 'queued') return { success: true, data: { attachments: [], queued: sent.name } }
    notifyViewerSync()
    return { success: true, data: { attachments: sent.attachments } }
  })

  // --- Obsidian IPC ---
  handleTrusted('open-deep-link', (_event, url: string) => {
    if (isDeepLinkAllowed(url)) {
      shell.openExternal(safeExternalUrl(url)).catch(() => { /* no handler for the scheme */ })
    }
  })

  // Quick Entry is saving a task with the note linked: this is the one place the note gets its
  // uid (D-OBS-1). Returns the link to store, or null when no note is being shown.
  handleTrusted('qe:resolve-obsidian-link', async () => {
    const link = await resolveShownObsidianLink()
    if (!link) return null
    return { deepLink: link.deepLink, noteName: link.noteName, isUidBased: link.isUidBased }
  })

  handleTrusted('test-obsidian-connection', async () => {
    const config = loadConfig()
    if (!config?.obsidian_api_key) return { success: false, error: t('system.obsidian.noApiKey') }
    try {
      const result = await testObsidianConnection(config.obsidian_api_key, config.obsidian_port || 27124)
      if (result.reachable) {
        return { success: true, data: result.noteName ? { noteName: result.noteName } : null }
      }
      return { success: false, error: t('system.obsidian.unreachable') }
    } catch {
      return { success: false, error: t('system.obsidian.unreachable') }
    }
  })

  handleTrusted('qe:upload-standalone-tasks', async (_event, projectId: number) => {
    const tasks = getAllStandaloneTasks()
    if (tasks.length === 0) return { success: true, uploaded: 0 }

    // Each task leaves the local store as soon as its upload succeeded, so a retry after
    // a partial failure only sends the ones that did not go through (D-IPC-1).
    const { uploaded, errors } = await uploadStandaloneTasks(tasks, {
      upload: (payload) => createTask(projectId, payload),
      // A task first reaches the server here: it gets the default reminder like any new task.
      defaultReminder: loadConfig(),
      remove: removeStandaloneTask,
      isAuthError,
    })

    if (errors.length === 0 && uploaded === tasks.length) {
      // Sweep what is left: completed tasks, which are never uploaded.
      clearStandaloneTasks()
    }

    if (errors.length > 0) {
      return { success: false, uploaded, error: errors[0], totalErrors: errors.length }
    }
    return { success: true, uploaded }
  })

  // --- Browser Link IPC ---
  handleTrusted('check-browser-host-registration', () => isRegistered())

  handleTrusted('register-browser-hosts', () => {
    const config = loadConfig()
    registerHosts({
      chromeExtensionId: config?.browser_extension_id || '',
      firefoxExtensionId: 'browser-link@vicu.app',
    })
    return isRegistered()
  })

  // Settings, About: this copy of Vicu and the system it runs on.
  handleTrusted('app:about-info', (): AboutInfo => ({
    host: 'electron',
    platform: process.platform,
    arch: process.arch,
    osVersion: process.getSystemVersion(),
    install: installFormOf({ packaged: app.isPackaged, platform: process.platform, appImage: Boolean(process.env.APPIMAGE) }),
  }))

  // --- Update Checker IPC ---
  handleTrusted('update:check', () => {
    return checkForUpdates(true)
  })

  handleTrusted('update:get-status', () => {
    return getCachedUpdateStatus()
  })

  handleTrusted('update:dismiss', (_event, version: string) => {
    const config = loadConfig()
    if (config) {
      config.update_check_dismissed_version = version
      saveConfig(config)
    }
  })

  handleTrusted('open-browser-extension-folder', () => {
    const base = app.isPackaged
      ? path.join(process.resourcesPath, 'extensions', 'browser')
      : path.join(app.getAppPath(), 'extensions', 'browser')
    if (!require('fs').existsSync(base)) return
    const manifest = path.join(base, 'manifest.json')
    shell.showItemInFolder(manifest)
  })

  // --- Task completion sound IPC ---
  handleTrusted('sound:pick', async () => {
    const win = getMainWindow()
    return pickAndCopySoundFile(win ?? null)
  })

  handleTrusted('sound:reset', () => {
    resetSoundToDefault()
  })

  handleTrusted('sound:read', () => {
    return readSoundBytes()
  })

  handleTrusted('sound:get-info', () => {
    return getSoundInfo()
  })
}

// Helper: notify main window to refresh its query cache. Pass the sender's
// webContents id to skip the echo when the main window initiated the change —
// its own mutation hooks already invalidate.
function notifyMainWindow(excludeWebContentsId?: number): void {
  try {
    const win = getMainWindow()
    if (win && !win.isDestroyed() && win.webContents.id !== excludeWebContentsId) {
      win.webContents.send('tasks-changed')
    }
  } catch { /* ignore */ }
}

const pickedFiles = new PickedFiles()

/** The attach dialog (several files), starting in the folder of the last pick; empty when cancelled. */
async function pickAttachmentPaths(): Promise<string[]> {
  const win = getMainWindow()
  const config = loadConfig()
  const dialogResult = await dialog.showOpenDialog(win!, {
    properties: ['openFile', 'multiSelections'],
    defaultPath: resolveDialogDefaultPath(
      config?.last_file_dialog_directory,
      app.getPath('documents')
    ),
  })
  if (dialogResult.canceled || dialogResult.filePaths.length === 0) return []
  if (config) {
    config.last_file_dialog_directory = directoryFromSelectedFile(dialogResult.filePaths[0])
    saveConfig(config)
  }
  return dialogResult.filePaths
}

type SentAttachment =
  | { kind: 'uploaded'; attachments: unknown[] }
  | { kind: 'queued'; name: string }
  | { kind: 'failed'; error: string }

/** Uploads one picked file to the task, or keeps it for later when the server cannot be reached. */
async function uploadAttachmentFile(taskId: number, filePath: string): Promise<SentAttachment> {
  // Size is checked against the server's limit from stat, before the file is read, and the read
  // is asynchronous: picking a huge file neither freezes the app nor fills memory (D-IPC-5).
  const loaded = await loadFileForUpload(filePath, { checkSize })
  if (!loaded.ok) return { kind: 'failed', error: loaded.error }
  const fileName = path.basename(filePath)
  const mimeType = getMimeType(fileName)
  const deps = taskWriteDeps()
  const outcome = await writeTask(
    deps,
    taskWrites.upload(deps.queue, { uploadTaskAttachment }, taskId, { bytes: loaded.buffer, name: fileName, mime: mimeType }),
    { queue: true }
  )
  if (outcome.kind === 'queued') return { kind: 'queued', name: fileName }
  if (outcome.kind === 'refused') return { kind: 'failed', error: outcome.result.error }
  // The server answers 201 even for a file it refused.
  const answer = readUploadAnswer(outcome.result.data)
  if (answer.error && answer.attachments.length === 0) return { kind: 'failed', error: answer.error }
  return { kind: 'uploaded', attachments: answer.attachments }
}

// Helper: notify Quick View to refresh
function notifyViewerSync(): void {
  try {
    const viewerWindow = getQuickViewWindow()
    if (viewerWindow && !viewerWindow.isDestroyed()) {
      viewerWindow.webContents.send('sync-completed')
    }
  } catch { /* ignore */ }
}

// Helper: guess MIME type from file extension
function getMimeType(fileName: string): string {
  const ext = path.extname(fileName).toLowerCase()
  const mimeMap: Record<string, string> = {
    '.pdf': 'application/pdf',
    '.doc': 'application/msword',
    '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    '.xls': 'application/vnd.ms-excel',
    '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    '.ppt': 'application/vnd.ms-powerpoint',
    '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    '.txt': 'text/plain',
    '.csv': 'text/csv',
    '.json': 'application/json',
    '.xml': 'application/xml',
    '.zip': 'application/zip',
    '.gz': 'application/gzip',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.gif': 'image/gif',
    '.svg': 'image/svg+xml',
    '.webp': 'image/webp',
    '.mp3': 'audio/mpeg',
    '.wav': 'audio/wav',
    '.mp4': 'video/mp4',
    '.webm': 'video/webm',
  }
  return mimeMap[ext] || 'application/octet-stream'
}
