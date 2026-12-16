import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const jwtFor = (secondsFromNow: number): string => {
  const payload = btoa(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + secondsFromNow }))
  return `header.${payload}.signature`
}

const json = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

const PROVIDER = {
  name: 'Authelia',
  key: 'authelia',
  auth_url: 'https://auth.example.com/api/oidc/authorization',
  client_id: 'vikunja',
  scope: 'openid profile email',
}

type Session = typeof import('../session')
let session: Session
let store: Map<string, string>
let assignedUrl: string | null
let replacedUrl: string | null
const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>()

function setLocation(href: string): void {
  const parsed = new URL(href)
  vi.stubGlobal('window', {
    location: {
      origin: parsed.origin,
      pathname: parsed.pathname,
      href: parsed.href,
      assign: (url: string) => {
        assignedUrl = url
      },
    },
    history: {
      replaceState: (_state: unknown, _title: string, url: string) => {
        replacedUrl = url
      },
    },
  })
}

function setSessionStorage(storage: { getItem: (k: string) => string | null; setItem: (k: string, v: string) => void; removeItem: (k: string) => void }): void {
  vi.stubGlobal('sessionStorage', storage)
}

beforeEach(async () => {
  vi.resetModules()
  fetchMock.mockReset()
  store = new Map()
  assignedUrl = null
  replacedUrl = null
  setLocation('https://vicu.test/')
  setSessionStorage({
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => { store.set(k, v) },
    removeItem: (k) => { store.delete(k) },
  })
  vi.stubGlobal('document', { visibilityState: 'visible', addEventListener: () => {} })
  vi.stubGlobal('fetch', fetchMock)
  session = await import('../session')
})

afterEach(() => {
  session.clearSession(false)
  vi.unstubAllGlobals()
})

describe('web OIDC redirect flow', () => {
  it('starts sign-in with the provider scope verbatim (no forced offline_access)', () => {
    void session.beginOidcSignIn(PROVIDER)

    expect(assignedUrl).not.toBeNull()
    const authUrl = new URL(assignedUrl!)
    expect(authUrl.origin + authUrl.pathname).toBe(PROVIDER.auth_url)
    expect(authUrl.searchParams.get('client_id')).toBe('vikunja')
    expect(authUrl.searchParams.get('redirect_uri')).toBe('https://vicu.test/auth/openid/authelia')
    expect(authUrl.searchParams.get('scope')).toBe('openid profile email')
    expect(authUrl.searchParams.get('state')).toBeTruthy()
  })

  it('works on plain HTTP origins where crypto.randomUUID is unavailable', () => {
    setLocation('http://192.168.1.20:8080/')
    vi.stubGlobal('crypto', {
      getRandomValues: (bytes: Uint8Array) => {
        bytes.fill(0xab)
        return bytes
      },
    })

    void session.beginOidcSignIn(PROVIDER)

    expect(assignedUrl).not.toBeNull()
    const authUrl = new URL(assignedUrl!)
    expect(authUrl.searchParams.get('redirect_uri')).toBe('http://192.168.1.20:8080/auth/openid/authelia')
    expect(authUrl.searchParams.get('state')).toBe('ab'.repeat(16))
  })

  it('exchanges the callback code for a JWT and records the sign-in outcome', async () => {
    void session.beginOidcSignIn(PROVIDER)
    const state = new URL(assignedUrl!).searchParams.get('state')!

    setLocation(`https://vicu.test/auth/openid/authelia?code=auth-code-1&state=${encodeURIComponent(state)}`)
    fetchMock.mockResolvedValueOnce(json(200, { token: jwtFor(600) }))

    expect(await session.finishOidcRedirect()).toBe(true)
    expect(replacedUrl).toBe('/')
    expect(session.sessionTokenSync()).toMatch(/^header\./)
    expect(session.takePendingSignIn()).toEqual({ providerKey: 'authelia' })
    expect(session.takePendingSignIn()).toBeNull()

    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('https://vicu.test/api/v2/auth/openid/authelia/callback')
    expect(JSON.parse(String(init?.body))).toEqual({
      code: 'auth-code-1',
      scope: 'openid profile email',
      redirect_url: 'https://vicu.test/auth/openid/authelia',
    })
  })

  it('keeps both totpRequired and error when a submitted TOTP passcode fails', async () => {
    void session.beginOidcSignIn(PROVIDER, '123456')
    const state = new URL(assignedUrl!).searchParams.get('state')!

    setLocation(`https://vicu.test/auth/openid/authelia?code=auth-code-2&state=${encodeURIComponent(state)}`)
    fetchMock.mockResolvedValueOnce(json(412, { code: 1017, message: 'Invalid TOTP passcode' }))

    expect(await session.finishOidcRedirect()).toBe(false)
    expect(session.takePendingSignIn()).toEqual({
      providerKey: 'authelia',
      totpRequired: true,
      error: 'Invalid TOTP passcode',
    })
  })

  it('reports an error when the callback arrives without pending state', async () => {
    setLocation('https://vicu.test/auth/openid/authelia?code=stale-code&state=abc')

    expect(await session.finishOidcRedirect()).toBe(false)
    expect(replacedUrl).toBe('/')
    expect(session.takePendingSignIn()).toEqual({
      providerKey: 'authelia',
      error: 'Sign-in expired or started in another tab. Please try again.',
    })
  })

  it('reports provider errors even when pending state is missing', async () => {
    setLocation('https://vicu.test/auth/openid/authelia?error=invalid_scope&error_description=Scope+not+allowed')

    expect(await session.finishOidcRedirect()).toBe(false)
    expect(session.takePendingSignIn()).toEqual({
      providerKey: 'authelia',
      error: 'Sign-in failed: invalid_scope — Scope not allowed',
    })
  })

  it('does not crash boot when sessionStorage.removeItem throws on callback', async () => {
    setLocation('https://vicu.test/auth/openid/authelia?code=abc&state=xyz')
    setSessionStorage({
      getItem: () => { throw new Error('SecurityError') },
      setItem: () => { throw new Error('SecurityError') },
      removeItem: () => { throw new Error('SecurityError') },
    })

    await expect(session.finishOidcRedirect()).resolves.toBe(false)
    expect(replacedUrl).toBe('/')
  })
})
