import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  bundledReleaseNotes,
  isStableVersion,
  missingNotesError,
  releaseNotesFileFor,
} from '../release-notes-plugin'

const FILES = ['released.json', 'v2.0.0', 'v2.9.0.md', 'v3.0.0.md', 'v3.0.1.md', 'v3.0.2.md', 'v3.1.0-beta.1.md']

describe('releaseNotesFileFor', () => {
  it('takes the version its own file', () => {
    expect(releaseNotesFileFor(FILES, '3.0.1')).toEqual({ file: 'v3.0.1.md', version: '3.0.1' })
    expect(releaseNotesFileFor(FILES, 'v3.0.2')).toEqual({ file: 'v3.0.2.md', version: '3.0.2' })
    expect(releaseNotesFileFor(FILES, '3.1.0-beta.1')?.file).toBe('v3.1.0-beta.1.md')
  })

  it('falls back to the newest file at or before the version', () => {
    expect(releaseNotesFileFor(FILES, '3.0.3')?.file).toBe('v3.0.2.md')
    // A pre-release comes before its release: 3.0.0-pro.12 is before 3.0.0.
    expect(releaseNotesFileFor(FILES, '3.0.0-pro.12')?.file).toBe('v2.9.0.md')
    expect(releaseNotesFileFor(FILES, '3.1.0')?.file).toBe('v3.1.0-beta.1.md')
    expect(releaseNotesFileFor(FILES, '3.10.0')?.file).toBe('v3.1.0-beta.1.md')
  })

  it('finds nothing before the first release or among other files', () => {
    expect(releaseNotesFileFor(FILES, '1.0.0')).toBeNull()
    expect(releaseNotesFileFor(['released.json', 'v2.0.0'], '3.0.0')).toBeNull()
  })
})

describe('the release guard of a production build', () => {
  it('knows a stable version from one with a suffix', () => {
    expect(isStableVersion('3.0.2')).toBe(true)
    expect(isStableVersion('v3.0.2')).toBe(true)
    expect(isStableVersion('3.1.0-beta.1')).toBe(false)
    expect(isStableVersion('3.0.0-pro.12')).toBe(false)
  })

  it('refuses a stable version without its own notes and lets a pre-release fall back', () => {
    const notes = (appVersion: string, exact: boolean) => ({ appVersion, notesVersion: '3.0.2', exact, markdown: '' })
    expect(missingNotesError(notes('3.0.2', true))).toBeNull()
    expect(missingNotesError(notes('3.0.3', false))).toContain('docs/releases/v3.0.3.md')
    expect(missingNotesError(notes('3.0.3-beta.1', false))).toBeNull()
  })

  it('carries the repository version\'s own notes', () => {
    const root = join(__dirname, '..', '..')
    const notes = bundledReleaseNotes(root, '3.0.2')
    expect(notes.exact).toBe(true)
    expect(notes.notesVersion).toBe('3.0.2')
    expect(notes.markdown).toMatch(/^# Vicu 3\.0\.2/)
  })
})
