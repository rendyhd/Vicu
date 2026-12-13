import { describe, expect, it } from 'vitest'
import { MIN_AGE_MS, childDigests, orphanVersions } from '../ghcr-cleanup.mjs'

const NOW = Date.parse('2026-12-13T12:00:00Z')
const old = '2026-12-01T00:00:00Z'
const version = (name, tags = [], created_at = old) => ({ id: name, name, created_at, metadata: { container: { tags } } })

describe('orphanVersions', () => {
  const versions = [
    version('sha256:edge', ['edge']),
    version('sha256:amd64'),
    version('sha256:arm64'),
    version('sha256:old-edge'),
    version('sha256:old-part'),
    version('sha256:fresh', [], new Date(NOW - MIN_AGE_MS + 1000).toISOString()),
  ]
  const referenced = new Set(['sha256:amd64', 'sha256:arm64'])

  it('keeps tagged images and the parts they name', () => {
    expect(orphanVersions(versions, referenced, NOW).map((v) => v.name)).toEqual(['sha256:old-edge', 'sha256:old-part'])
  })
  it('keeps what a publish running now may still name', () => {
    expect(orphanVersions(versions, referenced, NOW).map((v) => v.name)).not.toContain('sha256:fresh')
  })
  it('keeps a version without a readable date', () => {
    expect(orphanVersions([version('sha256:x', [], 'never')], new Set(), NOW)).toEqual([])
  })
})

describe('childDigests', () => {
  it('reads the parts of an index', () => {
    expect(childDigests({ manifests: [{ digest: 'sha256:a' }, { digest: 'sha256:b' }] })).toEqual(['sha256:a', 'sha256:b'])
  })
  it('gives none for a single image', () => {
    expect(childDigests({ config: {}, layers: [] })).toEqual([])
  })
})
