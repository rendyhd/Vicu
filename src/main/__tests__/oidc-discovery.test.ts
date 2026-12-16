import { beforeEach, describe, expect, it, vi } from 'vitest'

const hostFetchMock = vi.fn<(url: string, init?: { signal?: AbortSignal }) => Promise<Response>>()

vi.mock('@host/http', () => ({
  hostFetch: (...args: Parameters<typeof hostFetchMock>) => hostFetchMock(...args),
}))

import { discoverAuthMethods, discoverProviders } from '../auth/oidc-discovery'

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

const PROVIDER = {
  name: 'Authelia',
  key: 'authelia',
  auth_url: 'https://auth.example.com/api/oidc/authorization',
  client_id: 'vikunja',
  scope: 'openid profile email',
}

beforeEach(() => {
  hostFetchMock.mockReset()
})

describe('discoverAuthMethods', () => {
  it('returns discovered OIDC providers and frontend_url without a discovery_error', async () => {
    hostFetchMock.mockResolvedValueOnce(json({
      auth: {
        local: { enabled: true },
        openid_connect: { enabled: true, providers: [PROVIDER] },
      },
      totp_enabled: true,
      frontend_url: 'https://vikunja.example.com/',
    }))

    const info = await discoverAuthMethods('https://vicu.example.com/')
    expect(hostFetchMock).toHaveBeenCalledWith('https://vicu.example.com/api/v2/info', expect.any(Object))
    expect(info).toEqual({
      local_enabled: true,
      oidc_enabled: true,
      oidc_providers: [PROVIDER],
      totp_enabled: true,
      frontend_url: 'https://vikunja.example.com',
    })
    expect(info.discovery_error).toBeUndefined()
  })

  it('returns oidc_enabled false without a discovery_error when the server has no OIDC', async () => {
    hostFetchMock.mockResolvedValueOnce(json({
      auth: { local: { enabled: true }, openid_connect: { enabled: false, providers: [] } },
    }))

    const info = await discoverAuthMethods('https://vicu.example.com')
    expect(info.oidc_enabled).toBe(false)
    expect(info.oidc_providers).toEqual([])
    expect(info.discovery_error).toBeUndefined()
  })

  it('reports HTTP status in discovery_error on non-2xx responses', async () => {
    hostFetchMock.mockResolvedValueOnce(new Response('Bad Gateway', { status: 502 }))

    const info = await discoverAuthMethods('https://vicu.example.com')
    expect(info.oidc_enabled).toBe(false)
    expect(info.local_enabled).toBe(true)
    expect(info.discovery_error).toBe('HTTP 502 from /api/v2/info')
  })

  it('reports invalid non-JSON 200 responses (e.g. HTML from a misconfigured proxy)', async () => {
    hostFetchMock.mockResolvedValueOnce(new Response('<!DOCTYPE html><html></html>', { status: 200, headers: { 'Content-Type': 'text/html' } }))

    const info = await discoverAuthMethods('https://vicu.example.com')
    expect(info.oidc_enabled).toBe(false)
    expect(info.discovery_error).toMatch(/expected JSON/i)
  })

  it('reports unexpected non-object JSON responses', async () => {
    hostFetchMock.mockResolvedValueOnce(json([]))

    const info = await discoverAuthMethods('https://vicu.example.com')
    expect(info.discovery_error).toMatch(/unexpected response/i)
  })

  it('reports unreachable servers and timeouts', async () => {
    hostFetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    expect((await discoverAuthMethods('https://vicu.example.com')).discovery_error).toBe('Could not reach /api/v2/info')

    const abortError = new Error('The operation was aborted')
    abortError.name = 'AbortError'
    hostFetchMock.mockRejectedValueOnce(abortError)
    expect((await discoverAuthMethods('https://vicu.example.com')).discovery_error).toBe('Timed out waiting for /api/v2/info')
  })
})

describe('discoverProviders', () => {
  it('returns configured providers and empty array on failure', async () => {
    hostFetchMock.mockResolvedValueOnce(json({ auth: { openid_connect: { enabled: true, providers: [PROVIDER] } } }))
    expect(await discoverProviders('https://vicu.example.com')).toEqual([PROVIDER])

    hostFetchMock.mockResolvedValueOnce(new Response('Bad Gateway', { status: 502 }))
    expect(await discoverProviders('https://vicu.example.com')).toEqual([])
  })
})
