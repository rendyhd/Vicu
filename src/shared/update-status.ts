// What the update check found (src/main/update-checker.ts), as it crosses IPC to the windows.

export interface UpdateStatus {
  available: boolean
  currentVersion: string
  latestVersion: string
  releaseUrl: string
  releaseNotes: string
  /** When the latest release was published (ISO 8601, GitHub's `published_at`); empty when unknown. */
  publishedAt?: string
  /** True when the last check could not read GitHub; the other fields are then what was known before. */
  failed?: boolean
  /** When the last check ran (ms since the epoch). */
  checkedAt?: number
}
