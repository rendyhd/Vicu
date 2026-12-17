import { contextBridge, ipcRenderer } from 'electron'
import type { OfflineImageInput, OfflineLabelRef } from '../shared/offline-queue-types'
import type { RepeatPattern } from '../shared/repeat-pattern'

/** What the offline queue keeps alongside a create that could not reach the server (D-QE-1). */
interface QueuedCreateExtras {
  labels?: OfflineLabelRef[]
  images?: OfflineImageInput[]
  /** "When I get home": set on the server id once the create reaches the server, never queued. */
  location?: { place: string; trigger: 'arrive' | 'leave' }
  /** The time block `for 30m` made; part of the create. */
  block?: { start_date: string; end_date: string } | null
  /** The set days it repeats on (contract 27), kept under the task's id. */
  pattern?: RepeatPattern
}

// Page callbacks only ever receive the payload. The IpcRendererEvent carries
// `sender` (the ipcRenderer itself), which must not cross the context bridge.
contextBridge.exposeInMainWorld('quickEntryApi', {
  platform: process.platform as 'darwin' | 'win32' | 'linux',
  saveTask: (title: string, description: string | null, dueDate: string | null, projectId: number | null, priority?: number, repeatAfter?: number, repeatMode?: number, extras?: QueuedCreateExtras) =>
    ipcRenderer.invoke('qe:save-task', title, description, dueDate, projectId, priority, repeatAfter, repeatMode, extras),
  uploadAttachment: (taskId: number, fileData: Uint8Array, fileName: string, mimeType: string) =>
    ipcRenderer.invoke('upload-task-attachment', taskId, fileData, fileName, mimeType),
  fetchTaskAttachments: (taskId: number) =>
    ipcRenderer.invoke('fetch-task-attachments', taskId),
  // `options.baseDescription`: the notes the change started from (description format, "Notes
  // changed in two places"). Without `queue` the change needs the server's answer.
  updateTask: (taskId: number, task: Record<string, unknown>, options?: { baseDescription?: string }) =>
    ipcRenderer.invoke('update-task', taskId, task, typeof options?.baseDescription === 'string' ? { baseDescription: options.baseDescription } : undefined),
  closeWindow: () => ipcRenderer.invoke('qe:close-window'),
  openImport: (text: string) => ipcRenderer.invoke('qe:open-import', text),
  setHeight: (height: number) => ipcRenderer.invoke('qe:set-height', height),
  getConfig: () => ipcRenderer.invoke('qe:get-config'),
  getPendingCount: () => ipcRenderer.invoke('qe:get-pending-count'),
  getQueueCounts: () => ipcRenderer.invoke('qe:get-queue-counts'),
  queueFollowUps: (taskId: number, extras: QueuedCreateExtras, title?: string) =>
    ipcRenderer.invoke('qe:queue-follow-ups', taskId, extras, title),
  // Asks main for the final Obsidian link when a task is saved with the note linked; main writes
  // the note's uid at that point and only then.
  resolveObsidianLink: () => ipcRenderer.invoke('qe:resolve-obsidian-link'),
  fetchLabels: () => ipcRenderer.invoke('fetch-labels'),
  fetchProjects: () => ipcRenderer.invoke('fetch-projects', false),
  fetchPlaces: () => ipcRenderer.invoke('qe:get-places'),
  fetchPeople: () => ipcRenderer.invoke('qe:get-people'),
  ensurePerson: (name: string) => ipcRenderer.invoke('pro:ensure-person', name),
  addPromise: (taskId: number, person: number, mine: boolean, extra?: { to?: { person?: number; text?: string } | null; check_on?: string | null }) =>
    ipcRenderer.invoke('qe:add-promise', taskId, person, mine, extra),
  addLabelToTask: (taskId: number, labelId: number) => ipcRenderer.invoke('add-label-to-task', taskId, labelId),
  createLabel: (label: { title: string; hex_color?: string }) => ipcRenderer.invoke('create-label', label),
  getDateFormat: () => ipcRenderer.invoke('get-date-format'),
  onDateFormatChanged: (callback: (format: { locale: string; hour12: boolean }) => void) => {
    ipcRenderer.on('date-format-changed', (_event, format: { locale: string; hour12: boolean }) => callback(format))
  },
  getLanguage: () => ipcRenderer.invoke('get-language'),
  onLanguageChanged: (callback: (info: { language: string; system: string }) => void) => {
    ipcRenderer.on('language-changed', (_event, info: { language: string; system: string }) => callback(info))
  },
  // `prefill` is the text of a `vicu://add` link, else null.
  onShowWindow: (callback: (prefill: string | null) => void) => {
    ipcRenderer.on('window-shown', (_event, prefill: unknown) => callback(typeof prefill === 'string' ? prefill : null))
  },
  onHideWindow: (callback: () => void) => {
    ipcRenderer.on('window-hidden', () => callback())
  },
  onSyncCompleted: (callback: () => void) => {
    ipcRenderer.on('sync-completed', () => callback())
  },
  onDragHover: (callback: (hovering: boolean) => void) => {
    ipcRenderer.on('drag-hover', (_event, hovering: boolean) => callback(hovering))
  },
  onObsidianContext: (callback: (context: {
    deepLink: string; noteName: string; vaultName: string; isUidBased: boolean; mode: 'ask' | 'always'
  } | null) => void) => {
    ipcRenderer.on('obsidian-context', (_event, context) => callback(context))
  },
  onBrowserContext: (callback: (context: {
    url: string; title: string; displayTitle: string; mode: 'ask' | 'always'
  } | null) => void) => {
    ipcRenderer.on('browser-context', (_event, context) => callback(context))
  },
})
