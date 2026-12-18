import { t } from '../../shared/i18n'
import type { CustomListSyncStatus, UnsyncedDocuments } from './vikunja-types'

/**
 * Custom-list and synced-settings changes that have not reached the server, as the sync panel
 * shows them. They are not in the offline queue: each document keeps its own unsynced copy in main
 * (`synced-document-service.ts`), and discarding takes it back to the server's copy.
 */

export interface UnsyncedDocumentItem {
  key: keyof UnsyncedDocuments
  label: string
  /** Where its sync stands, in words. */
  note: string
}

function documentLabel(key: keyof UnsyncedDocuments): string {
  switch (key) {
    case 'customLists': return t('sync.unsynced.customLists')
    case 'preferences': return t('sync.unsynced.preferences')
    case 'proLedger': return t('sync.unsynced.proLedger')
  }
}

const DOCUMENT_KEYS: Array<keyof UnsyncedDocuments> = ['customLists', 'preferences', 'proLedger']

function statusNote(status: CustomListSyncStatus): string {
  switch (status.state) {
    case 'offline':
      return t('sync.unsynced.sentWhenReachable')
    case 'error':
    case 'update_required':
      return status.message
    case 'syncing':
      return t('sync.unsynced.sendingNow')
    case 'pending':
      return status.message ? `${status.message}.` : t('sync.unsynced.sendingSoon')
    default:
      return t('sync.unsynced.sendingSoon')
  }
}

export function unsyncedDocumentItems(documents: UnsyncedDocuments | undefined): UnsyncedDocumentItem[] {
  if (!documents) return []
  return DOCUMENT_KEYS.flatMap((key) => {
    const status = documents[key]
    return status ? [{ key, label: documentLabel(key), note: statusNote(status) }] : []
  })
}

/**
 * The part of the sidebar status label for documents that are stuck (offline, refused, or waiting
 * for an update), or null. A change that is only on its way is not worth a sidebar button.
 */
export function stalledDocumentsLabel(documents: UnsyncedDocuments | undefined): string | null {
  const stalled = (status: CustomListSyncStatus | null | undefined) =>
    !!status && (status.state === 'offline' || status.state === 'error' || status.state === 'update_required')
  const lists = stalled(documents?.customLists)
  const settings = stalled(documents?.preferences) || stalled(documents?.proLedger)
  if (lists && settings) return t('sync.unsynced.stalledBoth')
  if (lists) return t('sync.unsynced.stalledLists')
  if (settings) return t('sync.unsynced.stalledSettings')
  return null
}

/** The confirmation before discarding them. */
export function discardDocumentsPrompt(items: UnsyncedDocumentItem[]): string {
  const lists = items.some((item) => item.key === 'customLists')
  const settings = items.some((item) => item.key === 'preferences')
  if (lists && settings) return t('sync.unsynced.discardBoth')
  if (lists) return t('sync.unsynced.discardLists')
  return t('sync.unsynced.discardSettings')
}
