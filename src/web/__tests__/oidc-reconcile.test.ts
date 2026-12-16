import { readFileSync } from 'fs'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const storageState = vi.hoisted(() => ({
  docs: new Map<string, string>(),
  flushCount: 0,
}))

const mockState = vi.hoisted(() => ({
  token: 'header.eyJleHAiOjQxMDI0NDQ4MDB9.sig' as string | null,
  pending: { providerKey: 'authelia' } as { providerKey: string; error?: string; totpRequired?: boolean } | null,
  user: { id: 42, username: 'alice', email: 'alice@example.com', name: 'Alice' } as { id: number; username: string; email: string; name: string } | null,
}))

vi.mock('@host/storage', () => ({
  readStoredConfig: <T,>(parse: (raw: string) => T) => {
    const raw = storageState.docs.get('config')
    return raw !== undefined ? { value: parse(raw), recovered: false } : null
  },
  writeStoredConfig: (json: string) => {
    storageState.docs.set('config', json)
  },
  openCarrierIdStore: () => ({ get: () => null, set: () => {}, remove: () => {} }),
}))

vi.mock('../host/storage', () => ({
  readDocument: (name: string) => storageState.docs.get(name) ?? null,
  writeDocument: (name: string, text: string | null) => {
    if (text === null) storageState.docs.delete(name)
    else storageState.docs.set(name, text)
  },
  flushDocuments: async () => {
    storageState.flushCount += 1
  },
}))

vi.mock('../session', () => ({
  beginOidcSignIn: vi.fn(),
  loginWithPassword: vi.fn(),
  logoutSession: vi.fn(),
  renewSession: vi.fn(),
  sessionToken: async () => mockState.token ?? '',
  sessionTokenSync: () => mockState.token,
  takePendingSignIn: () => {
    const value = mockState.pending
    mockState.pending = null
    return value
  },
}))

vi.mock('../../main/auth/user-info', () => ({
  fetchCurrentUser: async () => mockState.user,
}))

import { dropConfigCache, loadConfig, saveConfig, normalizeConfig } from '../../main/config'
import { resetKnownUserCache } from '../../main/known-user'
import { reconcileOidcSignIn, registerWebHandlers } from '../handlers'

beforeEach(() => {
  storageState.docs.clear()
  storageState.flushCount = 0
  mockState.token = 'header.eyJleHAiOjQxMDI0NDQ4MDB9.sig'
  mockState.pending = { providerKey: 'authelia' }
  mockState.user = { id: 42, username: 'alice', email: 'alice@example.com', name: 'Alice' }
  dropConfigCache()
  resetKnownUserCache()
  vi.stubGlobal('window', {
    location: { origin: 'https://vicu.test' },
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('reconcileOidcSignIn', () => {
  it('seeds an in-memory OIDC connection when persistent storage was empty (private window)', async () => {
    await reconcileOidcSignIn()

    const config = loadConfig()
    expect(config?.vikunja_url).toBe('https://vicu.test')
    expect(config?.auth_method).toBe('oidc')
    expect(config?.inbox_project_id).toBe(0)
    // Pending sign-in stays available for SetupView to read and proceed.
    expect(mockState.pending).toEqual({ providerKey: 'authelia' })
  })

  it('consumes pending sign-in and keeps inbox when the same user re-authenticates', async () => {
    saveConfig(normalizeConfig({
      vikunja_url: 'https://vicu.test',
      auth_method: 'oidc',
      inbox_project_id: 7,
      account_owner: { server: 'https://vicu.test', id: 42 },
    }))

    await reconcileOidcSignIn()

    expect(mockState.pending).toBeNull()
    expect(loadConfig()?.inbox_project_id).toBe(7)
    expect(storageState.flushCount).toBe(1)
  })

  it('clears the previous user data and resets inbox when a different user re-authenticates', async () => {
    saveConfig(normalizeConfig({
      vikunja_url: 'https://vicu.test',
      auth_method: 'oidc',
      inbox_project_id: 7,
      account_owner: { server: 'https://vicu.test', id: 42 },
      custom_lists: [{ id: 'l1', name: 'Alice list' }],
    }))
    mockState.user = { id: 99, username: 'bob', email: 'bob@example.com', name: 'Bob' }

    await reconcileOidcSignIn()

    const config = loadConfig()
    expect(mockState.pending).toBeNull()
    expect(config?.inbox_project_id).toBe(0)
    expect(config?.custom_lists).toBeUndefined()
    expect(config?.account_owner).toEqual({ server: 'https://vicu.test', id: 99 })
    expect(storageState.flushCount).toBe(1)
  })
})

describe('save-connection-config', () => {
  it('flushes document storage before resolving (so sign-out reload cannot abort the write)', async () => {
    const handlers = new Map<string, (...args: unknown[]) => unknown>()
    registerWebHandlers((channel, listener) => {
      handlers.set(channel, listener as (...args: unknown[]) => unknown)
    })

    const saveConnection = handlers.get('save-connection-config')!
    await saveConnection({ sender: { id: 1 } }, {
      vikunja_url: '',
      api_token: '',
      auth_method: 'api_token',
      inbox_project_id: 0,
    })

    expect(storageState.flushCount).toBe(1)
    expect(loadConfig()?.vikunja_url).toBe('')
  })
})

describe('docker/web/default.conf.template', () => {
  const conf = readFileSync(join(__dirname, '..', '..', '..', 'docker', 'web', 'default.conf.template'), 'utf8')

  it('normalizes trailing slashes, sends upstream Host and enables TLS SNI', () => {
    expect(conf).toContain('proxy_pass $vicu_vikunja_base$request_uri;')
    expect(conf).toContain('proxy_set_header Host $vicu_vikunja_host;')
    expect(conf).toContain('proxy_ssl_server_name on;')
    expect(conf).toContain('proxy_ssl_name $vicu_vikunja_sni;')
    expect(conf).not.toContain('proxy_set_header Host $http_host;')
  })
})
