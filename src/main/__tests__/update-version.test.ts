import { describe, expect, it } from 'vitest'
import { compareVersions, failedUpdateStatus, isNewerVersion, updateStatusFromRelease } from '../update-version'

describe('compareVersions', () => {
  it.each<[string, string, number]>([
    ['1.8.1', '1.8.1', 0],
    ['v1.8.1', '1.8.1', 0],
    ['1.8.1', '1.8.2', -1],
    ['1.8.2', '1.8.1', 1],
    ['1.9.0', '1.8.9', 1],
    ['2.0.0', '1.99.99', 1],
    // numeric parts compare as numbers, not text
    ['1.10.0', '1.9.0', 1],
    ['1.9.0', '1.10.0', -1],
    // a missing part is zero
    ['1.9', '1.9.0', 0],
    ['1', '1.0.0', 0],
    ['1.9', '1.9.1', -1],
    // build metadata never counts
    ['1.9.0+build.5', '1.9.0', 0],
    ['1.9.0+a', '1.9.0+b', 0],
  ])('%s vs %s is %d', (a, b, expected) => {
    expect(Math.sign(compareVersions(a, b))).toBe(expected)
  })

  describe('prereleases', () => {
    it.each<[string, string, number]>([
      ['1.9.0-beta.1', '1.9.0', -1],
      ['1.9.0', '1.9.0-beta.1', 1],
      ['1.9.0-beta.1', '1.9.0-beta.1', 0],
      ['1.9.0-alpha', '1.9.0-beta', -1],
      ['1.9.0-beta.2', '1.9.0-beta.11', -1],
      ['1.9.0-beta.11', '1.9.0-beta.2', 1],
      ['1.9.0-alpha', '1.9.0-alpha.1', -1],
      ['1.9.0-alpha.1', '1.9.0-alpha.beta', -1],
      ['1.9.0-alpha.beta', '1.9.0-beta', -1],
      ['1.9.0-beta', '1.9.0-beta.2', -1],
      ['1.9.0-rc.1', '1.9.0-beta.9', 1],
      // the core version decides before the prerelease does
      ['1.9.0-beta.1', '1.8.9', 1],
      ['1.8.9', '1.9.0-beta.1', -1],
      ['1.9.0-0', '1.9.0-1', -1],
    ])('%s vs %s is %d', (a, b, expected) => {
      expect(Math.sign(compareVersions(a, b))).toBe(expected)
    })

    it('compares long numeric identifiers without losing precision', () => {
      expect(compareVersions('1.0.0-9007199254740993', '1.0.0-9007199254740992')).toBeGreaterThan(0)
    })
  })

  describe('never NaN', () => {
    it.each(['', 'x', 'v', '1.x.3', 'latest', '1..2', '-', '1.2.3-', '..', 'v1.beta.2'])('on %j', (garbage) => {
      expect(Number.isNaN(compareVersions(garbage, '1.0.0'))).toBe(false)
      expect(Number.isNaN(compareVersions('1.0.0', garbage))).toBe(false)
      expect(Number.isNaN(compareVersions(garbage, garbage))).toBe(false)
    })

    it('treats an unreadable version as 0.0.0', () => {
      expect(compareVersions('nonsense', '0.0.0')).toBe(0)
      expect(compareVersions('nonsense', '0.0.1')).toBeLessThan(0)
    })
  })
})

describe('isNewerVersion', () => {
  it('is true only when the latest is ahead of the current', () => {
    expect(isNewerVersion('1.8.1', '1.9.0')).toBe(true)
    expect(isNewerVersion('1.9.0', '1.9.0')).toBe(false)
    expect(isNewerVersion('1.9.1', '1.9.0')).toBe(false)
  })

  it('offers the release over the prerelease it follows', () => {
    expect(isNewerVersion('1.9.0-beta.1', '1.9.0')).toBe(true)
    expect(isNewerVersion('1.9.0-beta.1', '1.9.0-beta.2')).toBe(true)
    expect(isNewerVersion('1.9.0', '1.9.0-beta.2')).toBe(false)
  })

  it('does not offer an update for a tag that cannot be read', () => {
    expect(isNewerVersion('1.8.1', 'latest')).toBe(false)
    expect(isNewerVersion('1.8.1', '')).toBe(false)
  })
})

describe('updateStatusFromRelease', () => {
  const now = Date.UTC(2026, 11, 13, 9, 41)

  it('reads GitHub\'s latest release', () => {
    const status = updateStatusFromRelease('3.0.2', {
      tag_name: 'v3.0.3',
      html_url: 'https://github.com/rendyhd/vicu/releases/tag/v3.0.3',
      body: '# Vicu 3.0.3',
      published_at: '2026-12-12T10:00:00Z',
    }, now)
    expect(status).toEqual({
      available: true,
      currentVersion: '3.0.2',
      latestVersion: '3.0.3',
      releaseUrl: 'https://github.com/rendyhd/vicu/releases/tag/v3.0.3',
      releaseNotes: '# Vicu 3.0.3',
      publishedAt: '2026-12-12T10:00:00Z',
      failed: false,
      checkedAt: now,
    })
    expect(updateStatusFromRelease('3.0.3', { tag_name: 'v3.0.3' }, now)?.available).toBe(false)
  })

  it('takes an answer without a tag for a failed check', () => {
    for (const data of [null, 'x', {}, { tag_name: '' }, { message: 'API rate limit exceeded' }]) {
      expect(updateStatusFromRelease('3.0.2', data, now)).toBeNull()
    }
  })

  it('rejects release URLs outside github.com/rendyhd/vicu', () => {
    const evil = updateStatusFromRelease('3.0.2', {
      tag_name: 'v3.0.3',
      html_url: 'https://evil.example/rendyhd/vicu/releases',
    }, now)
    expect(evil?.releaseUrl).toBe('')
    const nonHttps = updateStatusFromRelease('3.0.2', {
      tag_name: 'v3.0.3',
      html_url: 'javascript:alert(1)',
    }, now)
    expect(nonHttps?.releaseUrl).toBe('')
  })
})

describe('failedUpdateStatus', () => {
  it('says the check failed instead of looking up to date', () => {
    expect(failedUpdateStatus('3.0.2', null, 5)).toEqual({
      available: false,
      currentVersion: '3.0.2',
      latestVersion: '3.0.2',
      releaseUrl: '',
      releaseNotes: '',
      failed: true,
      checkedAt: 5,
    })
  })

  it('keeps what an earlier check of this version found', () => {
    const earlier = updateStatusFromRelease('3.0.2', { tag_name: 'v3.0.3', html_url: 'u' }, 1)!
    expect(failedUpdateStatus('3.0.2', earlier, 9)).toMatchObject({ available: true, latestVersion: '3.0.3', failed: true, checkedAt: 9 })
    // An earlier check of another version (the app was updated since) is not kept.
    expect(failedUpdateStatus('3.0.3', earlier, 9).available).toBe(false)
  })
})
