import { create } from 'zustand'
import { api } from '@/lib/api'
import { can } from '@/lib/capabilities'
import type { UpdateStatus } from '../../shared/update-status'

/**
 * What the update check found, shared by the version button in the sidebar (its dot), the banner
 * and Settings, About. Main checks at start and every 12 hours (src/main/update-schedule.ts) and
 * tells the window; About can check by hand. Nothing here runs on a host without the update check
 * (the web version is updated with its server).
 */
interface UpdateState {
  status: UpdateStatus | null
  /** The version the user skipped (config `update_check_dismissed_version`). */
  skippedVersion: string | undefined
  /** A check started by hand is running. */
  checking: boolean
}

export const useUpdateStore = create<UpdateState>(() => ({
  status: null,
  skippedVersion: undefined,
  checking: false,
}))

let watching = false

/** Reads what main knows and follows its checks; once per window, from any component that shows it. */
export function watchUpdates(): void {
  if (watching || !can('updates')) return
  watching = true
  const take = (status: UpdateStatus | null): void => {
    if (status) useUpdateStore.setState({ status })
  }
  void api.getUpdateStatus().then(take).catch(() => {})
  void api.getConfig().then((config) => {
    useUpdateStore.setState({ skippedVersion: config?.update_check_dismissed_version })
  }).catch(() => {})
  api.onUpdateAvailable(take)
  api.onUpdateStatus(take)
}

/** Asks GitHub now (Check for updates), also while the automatic check is off. */
export async function checkForUpdatesNow(): Promise<void> {
  if (!can('updates') || useUpdateStore.getState().checking) return
  useUpdateStore.setState({ checking: true })
  try {
    const status = await api.checkForUpdate()
    if (status) useUpdateStore.setState({ status })
  } finally {
    useUpdateStore.setState({ checking: false })
  }
}

/** Skip this version: no dot and no banner for it; the next version is announced again. */
export async function skipUpdateVersion(version: string): Promise<void> {
  if (!can('updates')) return
  useUpdateStore.setState({ skippedVersion: version })
  await api.dismissUpdate(version)
}
