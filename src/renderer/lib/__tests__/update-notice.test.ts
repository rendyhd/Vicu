import { describe, expect, it } from 'vitest'
import { hasNewerVersion, releasedOn, updateCardState, withoutAddedWebSection } from '../update-notice'
import type { UpdateStatus } from '../../../shared/update-status'

const status = (over: Partial<UpdateStatus> = {}): UpdateStatus => ({
  available: false,
  currentVersion: '3.0.2',
  latestVersion: '3.0.2',
  releaseUrl: '',
  releaseNotes: '',
  checkedAt: 1,
  ...over,
})

describe('hasNewerVersion', () => {
  it('shows a newer version until it is skipped', () => {
    expect(hasNewerVersion(null, undefined)).toBe(false)
    expect(hasNewerVersion(status(), undefined)).toBe(false)
    expect(hasNewerVersion(status({ available: true, latestVersion: '3.0.3' }), undefined)).toBe(true)
    expect(hasNewerVersion(status({ available: true, latestVersion: '3.0.3' }), '3.0.3')).toBe(false)
    // Skipping one version says nothing about the next.
    expect(hasNewerVersion(status({ available: true, latestVersion: '3.0.4' }), '3.0.3')).toBe(true)
  })
})

describe('updateCardState', () => {
  it('says what the last check found', () => {
    expect(updateCardState(null, undefined, false)).toBe('never')
    expect(updateCardState(null, undefined, true)).toBe('checking')
    expect(updateCardState(status(), undefined, false)).toBe('upToDate')
    expect(updateCardState(status({ failed: true }), undefined, false)).toBe('failed')
    expect(updateCardState(status({ available: true, latestVersion: '3.0.3' }), undefined, false)).toBe('available')
    expect(updateCardState(status({ available: true, latestVersion: '3.0.3' }), '3.0.3', false)).toBe('skipped')
  })

  it('keeps a newer version found earlier when a later check fails', () => {
    expect(updateCardState(status({ available: true, latestVersion: '3.0.3', failed: true }), undefined, false)).toBe('available')
  })
})

describe('releasedOn', () => {
  it('reads GitHub\'s date and nothing else', () => {
    expect(releasedOn(status({ publishedAt: '2026-12-12T10:00:00Z' }))?.toISOString()).toBe('2026-12-12T10:00:00.000Z')
    expect(releasedOn(status({ publishedAt: '' }))).toBeNull()
    expect(releasedOn(status({ publishedAt: 'soon' }))).toBeNull()
    expect(releasedOn(null)).toBeNull()
  })
})

describe('withoutAddedWebSection', () => {
  it('drops the section the release workflow adds and keeps the rest', () => {
    const notes = [
      '# Vicu 3.0.3',
      '',
      '### Fixes',
      '',
      '- **A fix.** Fixed.',
      '',
      '### Vicu web',
      '',
      'Vicu in a browser, as a container next to your Vikunja server, for x64 and arm64.',
      '',
      '```',
      'docker pull ghcr.io/rendyhd/vicu-web:3.0.3',
      '```',
      '',
      '### Issues and pull requests closed',
      '',
    ].join('\n')
    const out = withoutAddedWebSection(notes)
    expect(out).not.toContain('docker pull')
    expect(out).toContain('### Fixes')
    expect(out).toContain('### Issues and pull requests closed')
  })

  it('keeps a Vicu web section written about the feature', () => {
    const notes = '### Vicu web\n\nVicu now runs in a browser.\n'
    expect(withoutAddedWebSection(notes)).toBe(notes)
  })
})
