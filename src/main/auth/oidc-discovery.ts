import { hostFetch } from '@host/http'
import { normalizeHttpBaseUrl } from '../../shared/task-links'
import { t } from '../../shared/i18n'

export interface OIDCProvider {
  name: string
  key: string
  auth_url: string
  client_id: string
  scope: string
}

export interface ServerAuthInfo {
  local_enabled: boolean
  oidc_enabled: boolean
  oidc_providers: OIDCProvider[]
  totp_enabled: boolean
  /** Vikunja's publicly configured web URL (`frontend_url` from `/api/v2/info`), when valid. */
  frontend_url?: string
  /** Set when `/api/v2/info` could not be read, so Setup can warn instead of silently hiding SSO. */
  discovery_error?: string
}

interface InfoResponse {
  auth?: {
    local?: {
      enabled?: boolean
    }
    openid_connect?: {
      enabled?: boolean
      providers?: OIDCProvider[]
    }
  }
  totp_enabled?: boolean
  frontend_url?: string
}

const DISCOVERY_TIMEOUT = 10_000

/**
 * Fetch OIDC providers from the Vikunja `/api/v2/info` endpoint.
 * Returns an empty array if OIDC is not enabled, no providers exist,
 * or the request fails for any reason.
 */
export async function discoverProviders(vikunjaUrl: string): Promise<OIDCProvider[]> {
  const url = `${vikunjaUrl.replace(/\/+$/, '')}/api/v2/info`
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), DISCOVERY_TIMEOUT)

  try {
    const response = await hostFetch(url, { signal: controller.signal })

    if (!response.ok) return []

    const info = await response.json() as InfoResponse

    const oidc = info?.auth?.openid_connect
    if (!oidc?.enabled || !Array.isArray(oidc.providers)) return []

    return oidc.providers
  } catch {
    return []
  } finally {
    clearTimeout(timer)
  }
}

/**
 * Discover all available auth methods from the Vikunja `/api/v2/info` endpoint.
 * Defaults local_enabled to true (Vikunja's default when not specified).
 * When `/api/v2/info` cannot be reached or parsed, returns the fallback with
 * `discovery_error` populated so Setup can warn the user instead of silently hiding SSO.
 */
export async function discoverAuthMethods(vikunjaUrl: string): Promise<ServerAuthInfo> {
  const url = `${vikunjaUrl.replace(/\/+$/, '')}/api/v2/info`

  const fallback: ServerAuthInfo = {
    local_enabled: true,
    oidc_enabled: false,
    oidc_providers: [],
    totp_enabled: false,
  }

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), DISCOVERY_TIMEOUT)

  try {
    const response = await hostFetch(url, { signal: controller.signal })

    if (!response.ok) {
      return { ...fallback, discovery_error: t('system.auth.discovery.status', { status: response.status }) }
    }

    let parsed: unknown
    try {
      parsed = await response.json()
    } catch {
      return { ...fallback, discovery_error: t('system.auth.discovery.notJson') }
    }

    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { ...fallback, discovery_error: t('system.auth.discovery.unexpected') }
    }

    const info = parsed as InfoResponse
    const oidc = info.auth?.openid_connect
    const oidcEnabled = oidc?.enabled === true && Array.isArray(oidc.providers) && oidc.providers.length > 0
    const frontendUrl = normalizeHttpBaseUrl(info.frontend_url)

    return {
      local_enabled: info.auth?.local?.enabled !== false,
      oidc_enabled: oidcEnabled,
      oidc_providers: oidcEnabled ? oidc!.providers! : [],
      totp_enabled: info.totp_enabled === true,
      ...(frontendUrl ? { frontend_url: frontendUrl } : {}),
    }
  } catch (err) {
    const discovery_error = err instanceof Error && err.name === 'AbortError'
      ? t('system.auth.discovery.timedOut')
      : t('system.auth.discovery.unreachable')
    return { ...fallback, discovery_error }
  } finally {
    clearTimeout(timer)
  }
}
