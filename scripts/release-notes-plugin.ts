// The installed version's release notes in the build (Settings, About, "What's new in X.Y.Z").
//
// A Vite plugin that answers `import notes from 'virtual:vicu-release-notes'` with the Markdown of
// docs/releases/v<version>.md, the same file the GitHub release is made from, so the notes are never
// written twice. Only that one file goes into the bundle. When the exact version has no file (a
// development or pre-release build), the newest file at or before the version is used instead.
//
// A production build of a stable version (no suffix such as -beta.1) without its own file fails:
// the app would show an older release's notes as its own. The release workflow checks the same
// before it builds anything (.github/workflows/release.yml, create-release).
//
// Used by electron.vite.config.ts (renderer), vite.web.config.ts and vitest.config.ts.

import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Plugin } from 'vite'
import { compareVersions } from '../src/main/update-version'

export const RELEASE_NOTES_MODULE = 'virtual:vicu-release-notes'
const RESOLVED_ID = `\0${RELEASE_NOTES_MODULE}`

/** What the virtual module exports (declared for the renderer in src/renderer/virtual-modules.d.ts). */
export interface BundledReleaseNotes {
  /** The version of the build. */
  appVersion: string
  /** The version of the notes ("3.0.2"), or empty when no file was found. */
  notesVersion: string
  /** True when the notes are the installed version's own file. */
  exact: boolean
  markdown: string
}

const NOTES_FILE = /^v(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)\.md$/

/** A version without a suffix is a stable release ("3.0.2"; "3.1.0-beta.1" is not). */
export function isStableVersion(version: string): boolean {
  return /^\d+\.\d+\.\d+$/.test(version.trim().replace(/^v/i, ''))
}

/**
 * The notes file for a version among the file names of docs/releases: its own file, else the
 * newest one at or before it; null when there is none.
 */
export function releaseNotesFileFor(fileNames: readonly string[], version: string): { file: string; version: string } | null {
  const wanted = version.trim().replace(/^v/i, '')
  let best: { file: string; version: string } | null = null
  for (const file of fileNames) {
    const match = NOTES_FILE.exec(file)
    if (!match) continue
    const fileVersion = match[1]
    if (compareVersions(fileVersion, wanted) === 0) return { file, version: fileVersion }
    if (compareVersions(fileVersion, wanted) > 0) continue
    if (!best || compareVersions(fileVersion, best.version) > 0) best = { file, version: fileVersion }
  }
  return best
}

/** The version a build is for: what npm passes (`npm run build`), else package.json's. */
export function buildVersion(root: string): string {
  const fromNpm = process.env.npm_package_version
  if (fromNpm) return fromNpm
  try {
    const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { version?: unknown }
    return typeof pkg.version === 'string' ? pkg.version : '0.0.0'
  } catch {
    return '0.0.0'
  }
}

/** The notes the build carries, read from `<root>/docs/releases`. */
export function bundledReleaseNotes(root: string, version: string): BundledReleaseNotes {
  const dir = join(root, 'docs', 'releases')
  const names = existsSync(dir) ? readdirSync(dir) : []
  const picked = releaseNotesFileFor(names, version)
  const wanted = version.trim().replace(/^v/i, '')
  if (!picked) return { appVersion: wanted, notesVersion: '', exact: false, markdown: '' }
  return {
    appVersion: wanted,
    notesVersion: picked.version,
    exact: compareVersions(picked.version, wanted) === 0,
    markdown: readFileSync(join(dir, picked.file), 'utf8'),
  }
}

/** Why a production build may not go on, or null. */
export function missingNotesError(notes: BundledReleaseNotes): string | null {
  if (notes.exact || !isStableVersion(notes.appVersion)) return null
  return `docs/releases/v${notes.appVersion}.md is missing. Settings, About shows the installed version's release notes from that file: write it before building ${notes.appVersion}.`
}

export function releaseNotesPlugin(options: { root: string; version?: string }): Plugin {
  const version = options.version ?? buildVersion(options.root)
  let isBuild = false
  return {
    name: 'vicu-release-notes',
    configResolved(config) {
      isBuild = config.command === 'build' && config.mode === 'production'
    },
    buildStart() {
      if (!isBuild) return
      const error = missingNotesError(bundledReleaseNotes(options.root, version))
      if (error) this.error(error)
    },
    resolveId(id) {
      return id === RELEASE_NOTES_MODULE ? RESOLVED_ID : null
    },
    load(id) {
      if (id !== RESOLVED_ID) return null
      const notes = bundledReleaseNotes(options.root, version)
      if (notes.notesVersion) this.addWatchFile(join(options.root, 'docs', 'releases', `v${notes.notesVersion}.md`))
      return `export default ${JSON.stringify(notes)}\n`
    },
  }
}
