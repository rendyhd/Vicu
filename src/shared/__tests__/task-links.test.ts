import { describe, expect, it } from 'vitest'
import {
  buildTaskLink,
  DEFAULT_COPY_LINK_FORMAT,
  normalizeCopyLinkFormat,
  normalizeHttpBaseUrl,
  parsePositiveTaskId,
  parseTaskPathId,
} from '../task-links'

describe('normalizeCopyLinkFormat', () => {
  it('defaults to vicu_deeplink for missing or unknown values', () => {
    expect(DEFAULT_COPY_LINK_FORMAT).toBe('vicu_deeplink')
    expect(normalizeCopyLinkFormat(undefined)).toBe('vicu_deeplink')
    expect(normalizeCopyLinkFormat(null)).toBe('vicu_deeplink')
    expect(normalizeCopyLinkFormat('unknown')).toBe('vicu_deeplink')
    expect(normalizeCopyLinkFormat(123)).toBe('vicu_deeplink')
  })

  it('keeps known formats', () => {
    expect(normalizeCopyLinkFormat('vicu_deeplink')).toBe('vicu_deeplink')
    expect(normalizeCopyLinkFormat('vikunja')).toBe('vikunja')
    expect(normalizeCopyLinkFormat('vicu_web')).toBe('vicu_web')
  })
})

describe('normalizeHttpBaseUrl', () => {
  it('normalizes valid http and https URLs and strips trailing slashes, query and hash', () => {
    expect(normalizeHttpBaseUrl('https://vicu.example.com/')).toBe('https://vicu.example.com')
    expect(normalizeHttpBaseUrl('  https://vicu.example.com///  ')).toBe('https://vicu.example.com')
    expect(normalizeHttpBaseUrl('http://localhost:8080/')).toBe('http://localhost:8080')
    expect(normalizeHttpBaseUrl('https://tasks.example.com/app/?x=1#hash')).toBe('https://tasks.example.com/app')
  })

  it('rejects empty, malformed, or non-http(s) URLs', () => {
    expect(normalizeHttpBaseUrl('')).toBeNull()
    expect(normalizeHttpBaseUrl('   ')).toBeNull()
    expect(normalizeHttpBaseUrl(undefined)).toBeNull()
    expect(normalizeHttpBaseUrl('vicu.example.com')).toBeNull()
    expect(normalizeHttpBaseUrl('javascript:alert(1)')).toBeNull()
    expect(normalizeHttpBaseUrl('vicu://task/42')).toBeNull()
    expect(normalizeHttpBaseUrl('file:///C:/test')).toBeNull()
  })
})

describe('parsePositiveTaskId and parseTaskPathId', () => {
  it('parses valid positive integer task ids', () => {
    expect(parsePositiveTaskId('42')).toBe(42)
    expect(parsePositiveTaskId(' 7 ')).toBe(7)
    expect(parsePositiveTaskId('0')).toBeNull()
    expect(parsePositiveTaskId('-3')).toBeNull()
    expect(parsePositiveTaskId('abc')).toBeNull()
    expect(parsePositiveTaskId('1234567890123')).toBeNull()
  })

  it('extracts task ids from clean Vicu web paths only', () => {
    expect(parseTaskPathId('/task/42')).toBe(42)
    expect(parseTaskPathId('/task/42/')).toBe(42)
    expect(parseTaskPathId('/task/0')).toBeNull()
    expect(parseTaskPathId('/task/abc')).toBeNull()
    expect(parseTaskPathId('/tasks/42')).toBeNull()
    expect(parseTaskPathId('/task/42/extra')).toBeNull()
    expect(parseTaskPathId('/auth/openid/keycloak')).toBeNull()
    expect(parseTaskPathId('/')).toBeNull()
  })
})

describe('buildTaskLink', () => {
  it('rejects unsaved or invalid task ids', () => {
    expect(buildTaskLink(0, { format: 'vicu_deeplink' })).toEqual({ ok: false, reason: 'unsaved_task' })
    expect(buildTaskLink(-5, { format: 'vicu_deeplink' })).toEqual({ ok: false, reason: 'unsaved_task' })
    expect(buildTaskLink(1.5, { format: 'vicu_deeplink' })).toEqual({ ok: false, reason: 'unsaved_task' })
  })

  it('builds vicu:// deep links by default', () => {
    expect(buildTaskLink(42, { format: 'vicu_deeplink' })).toEqual({
      ok: true,
      url: 'vicu://task/42',
    })
  })

  it('builds Vikunja task links', () => {
    expect(buildTaskLink(42, { format: 'vikunja', vikunjaUrl: 'https://vikunja.example.com/' })).toEqual({
      ok: true,
      url: 'https://vikunja.example.com/tasks/42',
    })
    expect(buildTaskLink(42, { format: 'vikunja', vikunjaUrl: '' })).toEqual({
      ok: false,
      reason: 'missing_vikunja_url',
    })
    expect(buildTaskLink(42, { format: 'vikunja' })).toEqual({
      ok: false,
      reason: 'missing_vikunja_url',
    })
  })

  it('builds clean Vicu web task links from the configured URL or web origin fallback', () => {
    expect(buildTaskLink(42, { format: 'vicu_web', vicuWebUrl: 'https://vicu.example.com/' })).toEqual({
      ok: true,
      url: 'https://vicu.example.com/task/42',
    })
    expect(buildTaskLink(42, { format: 'vicu_web', vicuWebUrl: '', webOrigin: 'https://web.example.com' })).toEqual({
      ok: true,
      url: 'https://web.example.com/task/42',
    })
    expect(buildTaskLink(42, { format: 'vicu_web', vicuWebUrl: '' })).toEqual({
      ok: false,
      reason: 'missing_vicu_web_url',
    })
    expect(buildTaskLink(42, { format: 'vicu_web', vicuWebUrl: 'not-a-url', webOrigin: 'https://web.example.com' })).toEqual({
      ok: false,
      reason: 'invalid_vicu_web_url',
    })
  })
})
