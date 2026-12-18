import { t } from '../../shared/i18n'
/**
 * URL handling for the interactive OIDC login, free of Electron so it can be tested.
 */

export interface AuthorizationProvider {
  auth_url: string
  client_id: string
  scope: string
}

/**
 * The URL that starts the login in the sign-in window. Built with URL/URLSearchParams so a
 * `client_id` with reserved characters is encoded, and an `auth_url` that already has a query
 * (a tenant or prompt parameter) keeps it instead of getting a second `?`. The parameters Vicu
 * sets replace same-named ones from the server, so `state` and `response_type` cannot be
 * overridden by the provider list.
 *
 * Sends `provider.scope` as Vikunja advertises it (do not force `offline_access`: Vikunja manages
 * session renewal with its own refresh cookie rather than an IdP refresh token, and strict IdPs
 * such as Authelia reject unlisted scopes with `invalid_scope`).
 *
 * No PKCE: Vikunja's backend does the token exchange with the IdP using its own client secret and
 * does not forward our code_verifier, so sending a code_challenge fails with invalid_grant.
 */
export function buildAuthorizationUrl(
  provider: AuthorizationProvider,
  redirectUri: string,
  state: string,
  extraParams: Record<string, string> = {},
): string {
  let url: URL
  try {
    url = new URL(provider.auth_url)
  } catch {
    throw new Error(t('system.auth.invalidAuthorizationUrl'))
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new Error(t('system.auth.invalidAuthorizationUrl'))
  }

  const params = url.searchParams
  params.set('client_id', provider.client_id)
  params.set('redirect_uri', redirectUri)
  params.set('response_type', 'code')
  params.set('state', state)
  params.set('scope', provider.scope.trim())
  for (const [name, value] of Object.entries(extraParams)) params.set(name, value)
  // URLSearchParams writes a space as "+"; %20 is what encodeURIComponent produced before and is
  // understood by every provider. A literal plus is already %2B.
  url.search = params.toString().replace(/\+/g, '%20')
  return url.toString()
}

export type RedirectOutcome =
  | { kind: 'ignore' }
  | { kind: 'code'; code: string }
  | { kind: 'error'; message: string; error?: string; description?: string }

function stripTrailingSlashes(path: string): string {
  return path.replace(/\/+$/, '')
}

/** Wording of the error message, so the silent sign-in can keep its own. */
export interface RedirectWording {
  /** An English prefix for a message that is only logged (the silent sign-in). */
  errorPrefix?: string
  defaultErrorDescription?: string
  /** The message of the provider's error in the language shown; the default names an OIDC sign-in. */
  errorMessage?: (error: string, description: string) => string
}

const oidcFailedMessage = (error: string, description: string): string => t('system.auth.oidcFailed', { error, description })

/**
 * Decide what a navigation in the sign-in window means. Only the redirect URI itself counts
 * (same origin and path, not a longer path that merely starts with it). A code is accepted only
 * when the `state` it carries is the one this login started with: otherwise the response belongs
 * to some other login attempt and exchanging it could sign Vicu in to someone else's session.
 */
export function interpretRedirect(
  url: string,
  redirectUri: string,
  expectedState: string,
  wording: RedirectWording = {},
): RedirectOutcome {
  let parsed: URL
  let target: URL
  try {
    parsed = new URL(url)
    target = new URL(redirectUri)
  } catch {
    return { kind: 'ignore' }
  }
  if (parsed.origin !== target.origin || stripTrailingSlashes(parsed.pathname) !== stripTrailingSlashes(target.pathname)) {
    return { kind: 'ignore' }
  }

  const error = parsed.searchParams.get('error')
  if (error) {
    const description = parsed.searchParams.get('error_description') ?? wording.defaultErrorDescription ?? t('system.auth.unknownError')
    return {
      kind: 'error',
      error,
      description: parsed.searchParams.get('error_description') ?? undefined,
      message: wording.errorPrefix !== undefined
        ? `${wording.errorPrefix}: ${error} — ${description}`
        : (wording.errorMessage ?? oidcFailedMessage)(error, description),
    }
  }

  const code = parsed.searchParams.get('code')
  if (!code) return { kind: 'ignore' }

  const state = parsed.searchParams.get('state')
  if (!state || state !== expectedState) {
    return {
      kind: 'error',
      message: t('system.auth.stateMismatch'),
    }
  }
  return { kind: 'code', code }
}
