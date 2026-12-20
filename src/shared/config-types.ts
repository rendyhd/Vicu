/**
 * The shape of the app's persisted configuration, shared by the main process (which owns and
 * normalizes it, src/main/config.ts) and the renderer (which reads it over IPC and sends patches).
 * One definition: the two sides used to keep hand-written copies that drifted apart (D-CFG-3).
 *
 * This file has no imports, so every tsconfig can include it.
 */

// --- Custom lists ----------------------------------------------------------------------------

/** The sort keys a custom list may use, in the order the editor offers them (same as Android). */
import type { ProLedger } from './pro/ledger'
import type { RepeatPattern } from './repeat-pattern'
import type { SyncedPrefsDocument } from './synced-prefs'
import type { TodayRoutinesLimit } from './today-routines'
import type { ImportBase } from './saved-filter-import'
import type { CopyLinkFormat } from './task-links'

export type { CopyLinkFormat } from './task-links'

export const CUSTOM_LIST_SORT_FIELDS = [
  'due_date',
  'start_date',
  'end_date',
  'created',
  'updated',
  'done_at',
  'priority',
  'percent_done',
  'title',
  'done',
  'id',
  'position',
] as const
export type CustomListSortField = (typeof CUSTOM_LIST_SORT_FIELDS)[number]

export interface CustomListRevision {
  wall_time_ms: number
  counter: number
  device_id: string
}

/**
 * The filter of a synced list. Fields this version does not know (added by a newer app) are kept
 * as they are (cross-app semantics v1, section 3), hence the index signature.
 */
export interface CustomListWireFilter {
  project_ids: number[]
  project_filter_mode: 'include' | 'exclude'
  add_to_project_id: number
  sort_by: string
  order_by: string
  due_date_filter: string
  priority_filter: number[]
  label_ids: number[]
  include_done: boolean
  include_today_all_projects: boolean
  /** Whether date windows also include overdue tasks. Absent means true. */
  include_overdue?: boolean
  /** 'me', 'others' or 'nobody' (section 3.3 of the contract); another string is kept and is no condition. */
  assigned?: string
  /** 'unread' or 'any'; another string is kept and is no condition. */
  comments?: string
  /** Only tasks of shared projects. Written only when true. */
  shared_only?: boolean
  /** Only tasks changed on the last N local days, today included. Written only when a whole number of 1 or more. */
  changed_within_days?: number
  /** 'any' (has a reminder) or 'none' (section 3.2); another string is kept and is no condition. */
  reminder?: string
  /** 'hide' or 'only' (sections 3.2 and 3.10); another string is kept and is no condition. Written only when not empty. */
  blocked?: string
  /** Blockers first (section 3.6). Written only when true. */
  blockers_first?: boolean
  /** A condition in Vikunja's filter language (section 3.5). Written only when not empty. */
  rule?: string
  /** Whether the rule's terms also match a task without a value. Written only when true. */
  rule_include_nulls?: boolean
  /** Sort keys after sort_by (section 3.6). Written only when not empty. */
  then_by?: Array<{ sort_by: string; order_by: string }>
  /** Whether project_ids also matches active descendant subprojects (section 3.2). Written only when true. */
  include_subprojects?: boolean
  /** Project category ids to include or exclude (section 3.2). Written only when non-empty. */
  category_ids?: string[]
  /** 'exclude' removes listed categories; absent or anything else is 'include' (section 3.2). */
  category_filter_mode?: 'include' | 'exclude'
  /** Whether subtasks (tasks with a parenttask relation) are excluded (section 3.2). Written only when true. */
  exclude_subtasks?: boolean
  [unknownField: string]: unknown
}

export interface CustomListWire {
  id: string
  name: string
  icon: string
  /** Optional 6-digit hex colour (`#rrggbb`, lowercase); written only when set (section 3). */
  color?: string
  filter: CustomListWireFilter
  /** The Vikunja saved filter the list was imported from (section 3.7). */
  saved_filter_id?: number
  /** The Vikunja project view the list was imported from (section 3.9). */
  project_view?: { project_id: number; view_id: number }
  /** What the last import took from Vikunja (section 3.7, "The import base"). */
  import_base?: ImportBase
  [unknownField: string]: unknown
}

export interface CustomListSyncRecord {
  value: CustomListWire | null
  revision: CustomListRevision
}

export interface CustomListSyncDocumentV1 {
  version: 1
  lists: Record<string, CustomListSyncRecord>
  order: { ids: string[]; revision: CustomListRevision }
  /** The saved filters any device imported (section 3.7), merged as a union. */
  imported_saved_filters?: number[]
}

/**
 * The conditions of a list as the app keeps them in its config and shows them in the renderer.
 * `sort_by` and `due_date_filter` are strings: a list synced from a newer app may use a value this
 * version does not know, and it must survive the round trip (see CUSTOM_LIST_SORT_FIELDS for the
 * ones the editor offers).
 */
export interface CustomListFilter {
  project_ids: number[]
  project_filter_mode?: 'include' | 'exclude'
  /** 0 resolves to the configured Inbox. */
  add_to_project_id?: number
  sort_by: string
  order_by: string
  due_date_filter: string
  priority_filter?: number[]
  label_ids?: number[]
  include_done?: boolean
  include_today_all_projects?: boolean
  /** Whether the today / this week / this month windows also include overdue tasks. Absent means true. */
  include_overdue?: boolean
  /** 'me', 'others' or 'nobody' (section 3.3 of the contract); another string is kept and is no condition. */
  assigned?: string
  /** 'unread' or 'any'; another string is kept and is no condition. */
  comments?: string
  /** Only tasks of shared projects. Written only when true. */
  shared_only?: boolean
  /** Only tasks changed on the last N local days, today included. Written only when a whole number of 1 or more. */
  changed_within_days?: number
  /** 'any' (has a reminder) or 'none' (section 3.2); another string is kept and is no condition. */
  reminder?: string
  /** 'hide' or 'only' (sections 3.2 and 3.10); another string is kept and is no condition. Absent: show. */
  blocked?: string
  /** Blockers first (section 3.6). Written only when true. */
  blockers_first?: boolean
  /** A condition in Vikunja's filter language (section 3.5). */
  rule?: string
  /** Whether the rule's terms also match a task without a value. */
  rule_include_nulls?: boolean
  /** Sort keys after sort_by (section 3.6). */
  then_by?: Array<{ sort_by: string; order_by: string }>
  /** Whether project_ids also matches active descendant subprojects (section 3.2). */
  include_subprojects?: boolean
  /** Project category ids to include or exclude (section 3.2). */
  category_ids?: string[]
  /** 'exclude' removes listed categories; absent or anything else is 'include' (section 3.2). */
  category_filter_mode?: 'include' | 'exclude'
  /** Whether subtasks (tasks with a parenttask relation) are excluded (section 3.2). */
  exclude_subtasks?: boolean
  // Pro (section 3.8): written only when set, evaluated Pro on or off, kept by every version.
  /** 'available', 'remaining' or 'all'. */
  availability?: string
  flagged?: boolean
  /** Minutes; a whole number of 1 or more. */
  estimate_max?: number
  /** 'active', 'on_hold' or 'any'. */
  project_status?: string
  /** 'project', 'label', 'person', 'due', 'start', 'flagged' or 'none'. */
  group_by?: string
  /** What rows show, in order: 'project', 'labels', 'blocked', 'due', 'start', 'estimate', 'flag', 'notes'. */
  row_fields?: string[]
  /** The table's columns after the title: 'project', 'blocked', 'due', 'start', 'reminder', 'estimate', 'priority', 'flag'. */
  table_columns?: string[]
  /** 'theirs', 'mine' or 'any'. */
  promise?: string
  /** Label ids of people. */
  person?: number[]
  [unknownField: string]: unknown
}

export interface CustomList {
  id: string
  name: string
  icon?: string
  /** Optional 6-digit hex colour (`#rrggbb`, lowercase); absent means default icon colour. */
  color?: string
  filter: CustomListFilter
  /** The Vikunja saved filter the list was imported from (section 3.7). */
  saved_filter_id?: number
  /** The Vikunja project view the list was imported from (section 3.9). */
  project_view?: { project_id: number; view_id: number }
  /** What the last import took from Vikunja (section 3.7, "The import base"). */
  import_base?: ImportBase
  [unknownField: string]: unknown
}

/**
 * Canonical form of a custom list's synced colour (cross-app semantics section 3): lowercase
 * `#rrggbb`, accepting an optional leading `#` and surrounding whitespace; undefined otherwise.
 */
export function normalizeCustomListColor(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const digits = value.trim().replace(/^#/, '')
  return /^[0-9a-fA-F]{6}$/.test(digits) ? `#${digits.toLowerCase()}` : undefined
}

export type CustomListSyncStatus =
  | { state: 'idle'; last_synced_at?: string }
  | { state: 'syncing' }
  | { state: 'pending'; message?: string }
  | { state: 'offline'; message: string }
  | { state: 'error'; message: string }
  | { state: 'update_required'; message: string }
  | { state: 'local_only' }

/**
 * The synced documents (custom lists, synced settings) whose local copy holds changes the server
 * has not got: each one's sync status, or null when it has none. Not part of the offline queue.
 */
export interface UnsyncedDocuments {
  customLists: CustomListSyncStatus | null
  preferences: CustomListSyncStatus | null
  /** The Pro ledger (cross-app semantics 21.7); null while Pro is off. */
  proLedger?: CustomListSyncStatus | null
}

// --- Quick View, review, connection ----------------------------------------------------------

export interface ViewerFilter {
  project_ids: number[]
  sort_by: string
  order_by: string
  due_date_filter: string
  include_today_all_projects?: boolean
  custom_list_id?: string
  view_type?: 'today' | 'upcoming' | 'anytime'
  // The conditions of a custom list. The Quick View settings never write these; they are filled
  // in memory when the viewer points at a custom list (see src/main/quick-entry/viewer-filter.ts).
  project_filter_mode?: 'include' | 'exclude'
  include_done?: boolean
  include_overdue?: boolean
  priority_filter?: number[]
  label_ids?: number[]
  assigned?: string
  comments?: string
  shared_only?: boolean
  changed_within_days?: number
  reminder?: string
  blocked?: string
  blockers_first?: boolean
  rule?: string
  rule_include_nulls?: boolean
  then_by?: Array<{ sort_by: string; order_by: string }>
  include_subprojects?: boolean
  category_ids?: string[]
  category_filter_mode?: 'include' | 'exclude'
  exclude_subtasks?: boolean
}

export interface SecondaryProject {
  id: number
  title: string
}

export interface ReviewConfig {
  enabled: boolean
  default_cadence_days: number
  exclude_inbox: boolean
}

export type AuthMethod = 'api_token' | 'oidc' | 'password'

/**
 * What a setup, login or disconnect flow may change. Everything else in the config (preferences,
 * hotkeys, window state...) is kept by the main process.
 */
export interface ConnectionFields {
  vikunja_url: string
  api_token: string
  auth_method: AuthMethod
  /** Omit to keep the current inbox on the same server (0 on a different one). */
  inbox_project_id?: number
}

// --- The configuration -----------------------------------------------------------------------

export interface AppConfig {
  vikunja_url: string
  api_token: string
  inbox_project_id: number
  auth_method?: AuthMethod
  theme: 'light' | 'dark' | 'system'
  /**
   * The clock in dates and times: follow the system locale's hour cycle (the default), or force
   * the 12-hour or 24-hour clock for an OS custom format the web engine cannot see. Missing
   * means 'system'.
   */
  clock_format?: 'system' | '12h' | '24h'
  /**
   * The language the app shows (src/shared/i18n): 'system' follows the computer's preferred
   * languages, else the BCP 47 tag of a catalog in `locales/` ("nl", "pt-BR"). Per device, never
   * synced. Missing means 'system'.
   */
  language?: string
  /**
   * How much of a task a row shows (design-system section 4). Per device, never synced: a desktop
   * window and a phone differ in width. Missing means 'compact'.
   */
  row_density?: 'compact' | 'comfortable'
  window_bounds?: { x: number; y: number; width: number; height: number }
  sidebar_width?: number
  /**
   * Ids of the sidebar projects (areas) the person collapsed. Everything else shows its child
   * projects. Ids belong to one server, so this is dropped with the rest of the account's data.
   */
  sidebar_collapsed_projects?: number[]
  /**
   * Ids of the sidebar's project categories the person collapsed (cross-app semantics 13.3: per
   * device, never synced). They belong to one account, so this is dropped with its data.
   */
  sidebar_collapsed_categories?: string[]
  /**
   * The smart lists the person took out of the sidebar (`SIDEBAR_HIDEABLE_LISTS`). Per device and
   * kept through sign-out, like Android's drawer setting; never synced. A hidden list keeps working
   * and stays in the command palette. A name this version does not know (a newer one wrote it) is kept.
   */
  sidebar_hidden_lists?: string[]
  /**
   * The person's order of the sidebar: the smart lists and its blocks (`src/shared/sidebar-layout.ts`,
   * Settings → General → Sidebar). Missing or empty is the default order, with the Logbook in its own
   * row at the bottom. Per device and kept through sign-out, never synced.
   */
  sidebar_order?: string[]
  /** Whether Pro's sidebar section is collapsed to its header. Per device, never synced. */
  sidebar_pro_collapsed?: boolean
  /**
   * The other sidebar blocks the person folded to their header: `projects`, `lists`, `labels`
   * (issue rendyhd/Vicu-Mobile#129). Per device and kept through sign-out, never synced, like the
   * folded sections of the phone's drawer (vicu-android `DrawerFoldPrefsStore`). A name this
   * version does not know (a newer one wrote it) is kept.
   */
  sidebar_collapsed_blocks?: string[]
  /**
   * The person hid the sidebar in a wide window (the sidebar button or Mod+\). A narrow window
   * shows it as a drawer whatever this says (renderer `lib/sidebar-width.ts`). Per device, never synced.
   */
  sidebar_hidden?: boolean
  custom_lists?: CustomList[]
  /**
   * What this device knows about the account's Vikunja saved filters (cross-app semantics 3.7):
   * the filters the last project read found, whether the first connect imported them, the ones
   * put off with Not now, and the imported lists whose first-open notice was closed; and, per
   * filter id, the `updated` this device last read an imported filter at (`checked`), found it
   * changed in Vikunja at (`changed`) and put that change off at (`changed_dismissed`). Owned by main.
   */
  saved_filters?: {
    known: Array<{ id: number; title: string; updated?: string }>
    first_connect_done?: boolean
    dismissed?: number[]
    notice_closed?: string[]
    checked?: Record<string, string>
    changed?: Record<string, string>
    changed_dismissed?: Record<string, string>
  }
  /** Owned by the custom list service in the main process; the renderer never writes it. */
  custom_lists_sync?: {
    device_id: string
    document: CustomListSyncDocumentV1
    dirty: boolean
    carrier_task_id?: number
    last_synced_at?: string
  }
  /**
   * The synced preferences (cross-app semantics section 11): the local copy of the `vicu-prefs:v1`
   * carrier, owned by `src/main/synced-preferences.ts`; the renderer never writes it. `moved` is set
   * once the settings this device kept before they synced were moved into it (section 11.5).
   */
  synced_prefs_sync?: {
    device_id: string
    document: SyncedPrefsDocument
    dirty: boolean
    carrier_task_id?: number
    last_synced_at?: string
    moved?: boolean
    /**
     * Repeat patterns of tasks made offline, by their temporary (negative) id: they become
     * `repeat_pattern.<id>` entries once the task is on the server (section 27.6). Never synced.
     */
    pending_patterns?: Record<string, RepeatPattern>
  }
  /** The Pro ledger's local copy (cross-app semantics 21.7; owned by main, `src/main/pro-ledger-service.ts`). */
  pro_ledger_sync?: {
    device_id: string
    document: ProLedger
    dirty: boolean
    carrier_task_id?: number
    last_synced_at?: string
    synced_document?: ProLedger
  }
  /**
   * The signed-in Vikunja user, as `GET user` answered it (owned by main, `src/main/known-user.ts`).
   * Hidden tasks are read and written only when they belong to this user (cross-app semantics 10.3).
   */
  known_user?: { server: string; id: number }
  /**
   * The user the account data in this config belongs to (custom lists, synced settings, the Inbox).
   * Unlike `known_user` it outlives signing out, so a different user of the same server signing in
   * afterwards is noticed and does not inherit it (`claimAccountData` in `src/main/known-user.ts`).
   */
  account_owner?: { server: string; id: number }
  // Quick Entry / Quick View
  quick_entry_enabled?: boolean
  quick_view_enabled?: boolean
  quick_entry_hotkey?: string
  quick_view_hotkey?: string
  /**
   * The in-app voice shortcut (an Electron accelerator such as `Command+Shift+D`; '' or missing is
   * off, the default): hold it in the main window to say a task, or tap it to start and stop
   * (docs/voice-input.md).
   */
  voice_hotkey?: string
  quick_entry_default_project_id?: number
  exclamation_today?: boolean
  project_cycle_modifier?: 'ctrl' | 'alt' | 'ctrl+alt'
  secondary_projects?: SecondaryProject[]
  quick_entry_position?: { x: number; y: number }
  quick_view_position?: { x: number; y: number }
  viewer_filter?: ViewerFilter
  launch_on_startup?: boolean
  /** Start in the tray, without showing the main window, when launched at login. */
  start_hidden?: boolean
  standalone_mode?: boolean
  show_today_overdue_badge?: boolean
  /**
   * What the main window's close button does on Windows and Linux (`closeAction`): minimize to
   * the taskbar (the taskbar button and its count badge stay), hide to the tray, or quit. Missing
   * keeps the old rule: the tray while Quick Entry or Quick View is on, else quit. Per device.
   */
  close_action?: CloseAction
  /** Progress rings next to the projects in the sidebar. Missing means on. */
  show_project_progress?: boolean
  /** Each project's number of open tasks in the sidebar, beside the ring when both are on. Missing means off. */
  show_project_task_count?: boolean
  /** Whether a project's sidebar task count includes open tasks in its subprojects. Missing means off. */
  include_subproject_task_count?: boolean
  // Obsidian
  obsidian_mode?: 'off' | 'ask' | 'always'
  obsidian_api_key?: string
  obsidian_port?: number
  obsidian_vault_name?: string
  // Browser
  browser_link_mode?: 'off' | 'ask' | 'always'
  browser_extension_id?: string
  // Notifications
  notifications_enabled?: boolean
  notifications_persistent?: boolean
  notifications_daily_reminder_enabled?: boolean
  notifications_daily_reminder_time?: string
  notifications_secondary_reminder_enabled?: boolean
  notifications_secondary_reminder_time?: string
  notifications_overdue_enabled?: boolean
  notifications_due_today_enabled?: boolean
  notifications_upcoming_enabled?: boolean
  notifications_sound?: boolean
  // Task reminder settings
  notifications_task_reminder_sound?: boolean
  notifications_task_reminder_persistent?: boolean
  /** Seconds; 0 = disabled. */
  notifications_default_reminder_offset?: number
  notifications_default_reminder_relative_to?: 'due_date' | 'start_date' | 'end_date'
  // Update checker
  /** The release the user skipped (Skip this version); the check stays quiet about it. */
  update_check_dismissed_version?: string
  /** Check for updates automatically: at start and every 12 hours (Settings, About). On unless false. */
  update_check_enabled?: boolean
  // Migration flags
  hotkeys_migrated_macos?: boolean
  // NLP task parser
  nlp_enabled?: boolean
  nlp_syntax_mode?: 'todoist' | 'vikunja'
  // Delete confirmation
  confirm_before_delete?: boolean
  // Subtask presentation in task lists
  subtask_display?: 'inside_task' | 'expandable'
  // Task completion sound
  task_completion_sound_enabled?: boolean
  task_completion_sound_path?: string | null
  // Last directory used by file open dialogs (attachments, sound picker)
  last_file_dialog_directory?: string | null
  /** The username of the last password login; shown on the sign-in screen. */
  last_username?: string
  // Task context menu
  urgency_mode?: 'today' | 'important'
  /** Link format copied by the task context menu's "Copy link". Missing means 'vicu_deeplink'. */
  copy_link_format?: CopyLinkFormat
  /** Base URL of the user's Vicu web instance when `copy_link_format` is 'vicu_web'. */
  vicu_web_url?: string
  last_used_project_id?: number
  last_used_label_id?: number
  // Project review
  review?: ReviewConfig
  // Routines
  /** Routines feature (sidebar entry, Today section, reminders). Missing means on. */
  routines_enabled?: boolean
  /** Whether Today shows the routines still open today. Missing means on. */
  routines_in_today?: boolean
  /** How many due-now routines Today shows (cross-app semantics 6.10). Missing means 2. */
  routines_today_limit?: TodayRoutinesLimit
  /** Today's routine section is folded to its header (per device). */
  routines_today_folded?: boolean
  /** The Plan screen and Today's Day view (cross-app semantics 16.9): per device, off by default. */
  planner_enabled?: boolean
  /** The Plan screen's last view. */
  planner_view?: PlannerView
  /** The Plan screen's last source, a list name or a project id (`project:12`). */
  planner_source?: string
  /** Routine times on the timeline; on unless false. */
  planner_show_routines?: boolean
  /** A notification in the evening to plan tomorrow; off unless true. Local time, `HH:MM`. */
  planner_nudge?: string | null
  // Pro (cross-app semantics section 21): per device, never synced.
  /** The switch; off by default and never on in standalone mode (`isProEnabled`). */
  pro_enabled?: boolean
  /** The layers; a missing one is on. */
  pro_layers?: Partial<Record<'availability' | 'promises' | 'portfolio' | 'power', boolean>>
  /** Available, Remaining or All, per list key (`anytime`, `project:12`, `tag:4`, `list:<id>`). */
  pro_list_views?: Record<string, 'available' | 'remaining' | 'all'>
  /** Rows or columns per list key, with the visible columns. */
  pro_list_layouts?: Record<string, { layout: 'rows' | 'columns'; columns?: string[] }>
  /** Focus (section 21.14). */
  pro_focus?: { categories: string[]; projects: number[] } | null
  /** Pro data reaches the assistant only while this is on (decision 20). */
  pro_assistant?: boolean
  /** "Ask me tomorrow", once per due day (section 21.6). */
  pro_verdict_snooze?: Record<string, { due: string; until: string }>
  /** Follow-up lines dismissed for today (section 21.18): a line's key and the local day it shows again. */
  pro_followup_dismissed?: Record<string, string>
  /** The first-run notice about existing start dates was shown. */
  pro_onboarding_seen?: boolean
  // Work and Personal (cross-app semantics section 22): per device, never synced.
  /** The feature; off by default (`effectiveWorkMode`). Off, every list is as without it. */
  work_mode_enabled?: boolean
  /** Personal, Work or All; kept while the feature is off. */
  work_mode?: 'all' | 'work' | 'personal'
  /** Show All as a third option in the Personal/Work switch (off by default). */
  work_mode_show_all?: boolean
  /** Show the work label chip on task rows while in Work mode (off by default: hidden as noise). */
  work_mode_show_work_label?: boolean
  /** With this on, a device in Personal mode acts as one with Pro off (section 22.8). */
  pro_only_in_work?: boolean
}

// --- Defaults every reader shares -------------------------------------------------------------

/**
 * Quick Entry and Quick View are off until the user turns them on. `normalizeConfig` stores
 * `false` for a missing value, so every process that asks "is it on?" must read a missing value
 * the same way (it used to be "on" in the startup code and "off" everywhere else).
 */
export function isQuickEntryEnabled(config: Pick<AppConfig, 'quick_entry_enabled'> | null | undefined): boolean {
  return config?.quick_entry_enabled === true
}

export function isQuickViewEnabled(config: Pick<AppConfig, 'quick_view_enabled'> | null | undefined): boolean {
  return config?.quick_view_enabled === true
}

/** What the main window's close button does on Windows and Linux (macOS always hides it to the dock). */
export type CloseAction = 'minimize' | 'tray' | 'quit'

type CloseActionConfig = Pick<AppConfig, 'close_action' | 'quick_entry_enabled' | 'quick_view_enabled'>

/**
 * The close button's action. Unset keeps the behaviour from before the setting: hide to the tray
 * while there is one (Quick Entry or Quick View is on), else quit.
 */
export function closeAction(config: CloseActionConfig | null | undefined): CloseAction {
  const chosen = config?.close_action
  if (chosen === 'minimize' || chosen === 'tray' || chosen === 'quit') return chosen
  return isQuickEntryEnabled(config) || isQuickViewEnabled(config) ? 'tray' : 'quit'
}

/** The tray icon exists while Quick Entry or Quick View is on, or closing hides the window to it. */
export function wantsTray(config: CloseActionConfig | null | undefined): boolean {
  return isQuickEntryEnabled(config) || isQuickViewEnabled(config) || config?.close_action === 'tray'
}

/** The automatic update check is on unless the user turned it off (configs from before the setting have none). */
export function isUpdateCheckEnabled(config: Pick<AppConfig, 'update_check_enabled'> | null | undefined): boolean {
  return config?.update_check_enabled !== false
}

/** Routines are on unless the user turned them off (configs from before the setting have none). */
export function isRoutinesEnabled(config: Pick<AppConfig, 'routines_enabled'> | null | undefined): boolean {
  return config?.routines_enabled !== false
}

/** The smart lists Settings can take out of the sidebar, in the sidebar's order; the Inbox always stays. */
export const SIDEBAR_HIDEABLE_LISTS = ['today', 'plan', 'routines', 'upcoming', 'anytime', 'review', 'logbook'] as const
export type SidebarHideableList = (typeof SIDEBAR_HIDEABLE_LISTS)[number]

export type PlannerView = 'day' | '3days' | 'week'

/** Standalone tasks have no start and end date, so the planner needs a server. */
export function isPlannerEnabled(config: Pick<AppConfig, 'planner_enabled' | 'standalone_mode'> | null | undefined): boolean {
  return config?.planner_enabled === true && config.standalone_mode !== true
}

/** Whether the person took `list` out of the sidebar (Settings → General → Sidebar). */
export function isHiddenFromSidebar(config: Pick<AppConfig, 'sidebar_hidden_lists'> | null | undefined, list: string): boolean {
  return config?.sidebar_hidden_lists?.includes(list) === true
}

/** The hidden lists with `list` taken out of the sidebar or put back; names this version does not know stay. */
export function withSidebarListHidden(
  config: Pick<AppConfig, 'sidebar_hidden_lists'> | null | undefined,
  list: SidebarHideableList,
  hidden: boolean,
): string[] {
  const rest = (config?.sidebar_hidden_lists ?? []).filter((id) => id !== list)
  return hidden ? [...rest, list] : rest
}

/** Today lists open routines only while routines are on and the Today section is not turned off. */
export function showRoutinesInToday(
  config: Pick<AppConfig, 'routines_enabled' | 'routines_in_today'> | null | undefined,
): boolean {
  return isRoutinesEnabled(config) && config?.routines_in_today !== false
}
