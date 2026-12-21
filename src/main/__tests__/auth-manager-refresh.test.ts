import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { OidcSignInMode } from '../../shared/oidc-browser'

const state = vi.hoisted(() => ({
  mode: 'window' as OidcSignInMode,
  renewError: null as Error | null,
  silentReauth: vi.fn(async (_vikunjaUrl: string) => 'new-jwt'),
}))

vi.mock('electron', () => ({
  net: { fetch: vi.fn() },
}))

vi.mock('../config', () => ({
  loadConfig: () => ({ vikunja_url: 'https://tasks.example.com', auth_method: 'oidc' }),
}))

vi.mock('../auth/token-store', () => ({
  getBestToken: () => null,
  getJWT: () => null,
  isJWTExpired: () => true,
  getAPIToken: () => null,
  isAPITokenExpired: () => true,
  hasAPIToken: () => false,
  hasRefreshToken: () => true,
  getAPITokenExpiry: () => null,
  getOidcSignInMode: () => state.mode,
  clear: () => {},
  extractJWTExp: () => null,
  storeAPIToken: () => {},
}))

vi.mock('../auth/oidc-login', () => ({
  adoptLegacyBackupTokenId: vi.fn(async () => {}),
  createBackupAPIToken: vi.fn(async () => {}),
  loginWithOIDC: vi.fn(),
  revokeStoredBackupAPIToken: vi.fn(async () => true),
}))

vi.mock('../auth/oidc-browser-login', () => ({
  loginWithOIDCInBrowser: vi.fn(),
}))

vi.mock('../auth/password-login', () => ({
  loginWithPassword: vi.fn(),
}))

vi.mock('../auth/silent-reauth', () => ({
  silentReauth: (vikunjaUrl: string) => state.silentReauth(vikunjaUrl),
}))

vi.mock('../auth/jwt-renewal', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../auth/jwt-renewal')>()
  return {
    ...actual,
    renewJWT: async () => {
      throw state.renewError ?? new actual.JWTRenewalError('unauthorized', 'unauthorized', 401)
    },
  }
})

describe('AuthManager OIDC refresh', () => {
  beforeEach(() => {
    vi.resetModules()
    state.mode = 'window'
    state.renewError = null
    state.silentReauth.mockReset()
    state.silentReauth.mockResolvedValue('recovered-jwt')
    vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('skips hidden silentReauth when the user signed in through the system browser (passkey)', async () => {
    state.mode = 'browser'
    const { authManager } = await import('../auth/auth-manager')
    const events: string[] = []
    authManager.on((event) => events.push(event))

    await expect(authManager.getToken()).rejects.toThrow(/No valid authentication tokens/)
    expect(state.silentReauth).not.toHaveBeenCalled()
    expect(events).toContain('auth-required')
  })

  it('still attempts silentReauth when the user signed in through the in-app window', async () => {
    state.mode = 'window'
    const { authManager } = await import('../auth/auth-manager')

    try {
      await expect(authManager.getToken()).resolves.toBe('recovered-jwt')
      expect(state.silentReauth).toHaveBeenCalledWith('https://tasks.example.com')
      // Wait for the fire-and-forget backup-token check to finish before console mocks restore.
      await new Promise((resolve) => setTimeout(resolve, 10))
    } finally {
      await authManager.logout()
    }
  })
})
