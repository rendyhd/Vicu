import { useQuery, type QueryClient } from '@tanstack/react-query'
import { api } from '@/lib/api'
import { isWebHost } from '@/lib/capabilities'
import type { AppConfig } from '@/lib/vikunja-types'
import { normalizeHttpBaseUrl } from '../../shared/task-links'

function serverInfoQueryKey(vikunjaUrl: string) {
  return ['server-info', vikunjaUrl] as const
}

async function fetchServerInfo(serverUrl: string) {
  const info = await api.discoverAuthMethods(serverUrl)
  if (info.discovery_error) throw new Error(info.discovery_error)
  return info
}

/**
 * The Vikunja web UI base URL for "Copy link" when the Vikunja format is chosen:
 * - On desktop, `config.vikunja_url` is the Vikunja server address (available offline too).
 * - In Vicu web, `config.vikunja_url` is the Vicu web container origin (its API proxy), so we read
 *   Vikunja's configured `frontend_url` from `/api/v2/info` and cache it for the session.
 */
export function useVikunjaFrontendUrl(config: Pick<AppConfig, 'vikunja_url' | 'standalone_mode'> | null | undefined): string | null {
  const web = isWebHost()
  const serverUrl = config?.vikunja_url?.trim() || ''
  const enabled = web && !config?.standalone_mode && Boolean(serverUrl)

  const { data } = useQuery({
    queryKey: serverInfoQueryKey(serverUrl),
    queryFn: () => fetchServerInfo(serverUrl),
    enabled,
    staleTime: Infinity,
  })

  if (config?.standalone_mode || !serverUrl) return null
  if (!web) return normalizeHttpBaseUrl(serverUrl)
  return normalizeHttpBaseUrl(data?.frontend_url)
}

/**
 * Imperative counterpart for context-menu actions: returns the Vikunja web UI base URL, querying
 * `/api/v2/info` once (cached in TanStack Query) when running in Vicu web.
 */
export async function resolveVikunjaFrontendUrl(
  qc: QueryClient,
  config: Pick<AppConfig, 'vikunja_url' | 'standalone_mode'> | null | undefined,
): Promise<string | null> {
  const serverUrl = config?.vikunja_url?.trim() || ''
  if (config?.standalone_mode || !serverUrl) return null
  if (!isWebHost()) return normalizeHttpBaseUrl(serverUrl)
  try {
    const info = await qc.fetchQuery({
      queryKey: serverInfoQueryKey(serverUrl),
      queryFn: () => fetchServerInfo(serverUrl),
      staleTime: Infinity,
    })
    return normalizeHttpBaseUrl(info?.frontend_url)
  } catch {
    return null
  }
}
