import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  isEmptyReleaseNotes,
  isLeftOutSection,
  parseReleaseNotes,
  releaseNoteHighlights,
  releaseNoteItems,
} from '../release-notes'
import { compareVersions } from '../../main/update-version'

// The same cases as the mobile app's ReleaseNotesTest (util/ReleaseNotes.kt in vicu-android).

const sample = [
  '# Vicu 3.0.2 for Android and iOS',
  '',
  'Vicu 3.0.2 adds a Simplified Chinese translation and',
  'fixes for **recurring** notifications.',
  '',
  '### Languages',
  '',
  "- **Simplified Chinese (`zh-CN`).** Choose it in **Settings, General, Language**. Thanks to [@SomeBottle](https://github.com/SomeBottle). ([#122](https://github.com/rendyhd/Vicu-Mobile/pull/122))",
  '',
  '### Vicu Pro',
  '',
  'Pro adds two layers.',
  '',
  "- **Promises.** Track what you said you'd do,",
  '  wrapped onto a second line.',
  '  - A nested point.',
  '- A bullet without a title ([#120](https://x/120), [#113](https://x/113))',
  '',
  '### Issues and pull requests closed',
  '',
  '- [#118](https://github.com/rendyhd/Vicu-Mobile/pull/118) Add optional project grouping',
  '',
  'Thanks to [@SomeBottle](https://github.com/SomeBottle) for the pull requests.',
  '',
  '**Full changelog:** https://github.com/rendyhd/Vicu-Mobile/compare/v3.0.1...v3.0.2',
  '',
  '### Get it',
  '',
  '- **iPhone and iPad**: [App Store](https://apps.apple.com/)',
].join('\n')

describe('parseReleaseNotes', () => {
  it('reads the version, the intro and the sections', () => {
    const notes = parseReleaseNotes(sample)
    expect(notes.version).toBe('3.0.2')
    expect(notes.intro).toBe('Vicu 3.0.2 adds a Simplified Chinese translation and fixes for recurring notifications.')
    expect(notes.sections.map((s) => s.heading)).toEqual(['Languages', 'Vicu Pro'])
    expect(notes.sections[1].text).toBe('Pro adds two layers.')
  })

  it('takes the bold openings as the highlights', () => {
    expect(releaseNoteHighlights(parseReleaseNotes(sample))).toEqual([
      'Simplified Chinese (zh-CN)',
      'Promises',
      'A bullet without a title',
    ])
  })

  it('removes Markdown and references from item bodies', () => {
    const items = releaseNoteItems(parseReleaseNotes(sample))
    expect(items[0].body).toBe('Choose it in Settings, General, Language. Thanks to @SomeBottle.')
    expect(items[1].body).toBe("Track what you said you'd do, wrapped onto a second line.\nA nested point.")
    expect(items[2].title).toBe('')
    expect(items[2].body).toBe('A bullet without a title')
  })

  it('leaves out the parts written for the release page', () => {
    const notes = parseReleaseNotes(sample)
    const all = JSON.stringify(notes)
    expect(all).not.toContain('project grouping')
    expect(all).not.toContain('Full changelog')
    expect(all).not.toContain('App Store')
    expect(isLeftOutSection('Issues and pull requests closed')).toBe(true)
    expect(isLeftOutSection('Support Vicu')).toBe(true)
    expect(isLeftOutSection('Changelog')).toBe(true)
    expect(isLeftOutSection('Full changelog')).toBe(true)
    expect(isLeftOutSection('Fixes')).toBe(false)
  })

  it('reads empty and plain text', () => {
    expect(isEmptyReleaseNotes(parseReleaseNotes(''))).toBe(true)
    const plain = parseReleaseNotes('Just a line of text.')
    expect(plain.intro).toBe('Just a line of text.')
    expect(plain.version).toBe('')
  })

  it('reads CRLF line endings', () => {
    expect(releaseNoteItems(parseReleaseNotes(sample.replace(/\n/g, '\r\n')))).toHaveLength(3)
  })
})

describe('the release notes in docs/releases', () => {
  const dir = join(__dirname, '..', '..', '..', 'docs', 'releases')
  const files = readdirSync(dir).filter((name) => /^v\d+\.\d+\.\d+.*\.md$/.test(name))

  it('finds the files', () => {
    expect(files.length).toBeGreaterThan(5)
  })

  it('reads every file, each with its own version and something to show', () => {
    for (const file of files) {
      const notes = parseReleaseNotes(readFileSync(join(dir, file), 'utf8'))
      expect(notes.version, file).toBe(file.slice(1, -'.md'.length))
      expect(isEmptyReleaseNotes(notes), file).toBe(false)
      // Nothing of the release page's own parts reaches the app.
      expect(notes.sections.some((s) => isLeftOutSection(s.heading)), file).toBe(false)
    }
  })

  it('has highlights in the newest release', () => {
    const newest = files
      .map((file) => file.slice(1, -'.md'.length))
      .sort(compareVersions)
      .at(-1)!
    const notes = parseReleaseNotes(readFileSync(join(dir, `v${newest}.md`), 'utf8'))
    expect(releaseNoteHighlights(notes).length).toBeGreaterThan(0)
    for (const line of releaseNoteHighlights(notes)) {
      expect(line).not.toMatch(/\]\(|\*\*|`/)
    }
  })
})
