/// <reference path="../virtual-modules.d.ts" />
import bundled from 'virtual:vicu-release-notes'
import { EMPTY_RELEASE_NOTES, parseReleaseNotes, type ReleaseNotes } from '../../shared/release-notes'

// The release notes of the installed version, carried in the build (scripts/release-notes-plugin.ts
// reads docs/releases/v<version>.md, or the newest file before it when the version has none).

export interface InstalledReleaseNotes {
  /** The version the notes are for; empty when the build carries none. */
  version: string
  /** True when they are the installed version's own notes. */
  exact: boolean
  notes: ReleaseNotes
}

let parsed: InstalledReleaseNotes | null = null

export function installedReleaseNotes(): InstalledReleaseNotes {
  if (!parsed) {
    const notes = bundled.markdown ? parseReleaseNotes(bundled.markdown) : EMPTY_RELEASE_NOTES
    parsed = { version: bundled.notesVersion, exact: bundled.exact, notes }
  }
  return parsed
}
