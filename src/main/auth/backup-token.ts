import { randomBytes } from 'crypto'

// Naming and matching rules for the backup API token a Vicu install creates on
// the Vikunja server (D-AUTH-1). Pure functions only; the server calls live in
// oidc-login.ts.
//
// Titles look like `Vicu — MY-LAPTOP [a1b2c3]`. The bracketed suffix is a random
// id generated once per install (see install-id.ts), so stale-token cleanup only
// ever touches tokens created by this install. Two machines with the same host
// name get different suffixes and no longer delete each other's tokens. The
// Android app uses the same format.

export const BACKUP_TOKEN_TITLE_PREFIX = 'Vicu'
export const INSTALL_ID_LENGTH = 6

export interface ListedToken {
  id: number
  title: string
  /** RFC 3339 timestamp from `GET /tokens`. */
  expires_at?: string
}

/** Six lowercase hex characters, e.g. `a1b2c3`. */
export function generateInstallId(random: (size: number) => Uint8Array = randomBytes): string {
  const bytes = random(INSTALL_ID_LENGTH / 2)
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('').slice(0, INSTALL_ID_LENGTH)
}

export function isValidInstallId(id: unknown): id is string {
  return typeof id === 'string' && /^[0-9a-f]{6}$/.test(id)
}

/** Title used before the per-install suffix existed: `Vicu — <host name>`. */
export function legacyBackupTokenTitle(deviceName: string): string {
  return `${BACKUP_TOKEN_TITLE_PREFIX} — ${deviceName}`
}

export function buildBackupTokenTitle(deviceName: string, installId: string): string {
  return `${legacyBackupTokenTitle(deviceName)} [${installId}]`
}

/** True when `title` is a Vicu token carrying this install's id (any host name). */
export function isOwnedByInstall(title: unknown, installId: string): boolean {
  return (
    isValidInstallId(installId) &&
    typeof title === 'string' &&
    title.startsWith(BACKUP_TOKEN_TITLE_PREFIX) &&
    title.endsWith(`[${installId}]`)
  )
}

/**
 * Ids of this install's tokens other than `keepId`: the stale ones to delete.
 * Tokens from other installs, other apps and the user's own tokens never match.
 */
export function selectSiblingTokenIds(tokens: ListedToken[], installId: string, keepId: number): number[] {
  return tokens.filter((t) => t.id !== keepId && isOwnedByInstall(t.title, installId)).map((t) => t.id)
}

/**
 * Find the token an older Vicu version created on this machine, so it can be
 * revoked. Those tokens have the bare title `Vicu — <host name>` and no stored
 * id, and the title alone cannot tell two machines with the same host name
 * apart. The expiry can: it was set to creation time plus 365 days and stored
 * locally as unix seconds, so a token that has both our title and exactly our
 * expiry (to the second) is ours. Returns null when there is no such token or
 * the match is ambiguous.
 */
export function findLegacyOwnToken(
  tokens: ListedToken[],
  deviceName: string,
  expiresAtUnix: number | null
): ListedToken | null {
  if (expiresAtUnix == null || !Number.isFinite(expiresAtUnix)) return null
  const legacyTitle = legacyBackupTokenTitle(deviceName)
  const matches = tokens.filter((t) => {
    if (t.title !== legacyTitle || typeof t.expires_at !== 'string') return false
    const ms = Date.parse(t.expires_at)
    if (Number.isNaN(ms)) return false
    return Math.abs(Math.floor(ms / 1000) - expiresAtUnix) <= 1
  })
  return matches.length === 1 ? matches[0] : null
}

/**
 * Vikunja route groups and permissions Vicu actually calls (S-18). Intersecting `/api/v2/routes`
 * against this allowlist keeps the backup API token narrow — excluding admin, webhooks, teams,
 * public link shares (`projects_shares`), CalDAV, feeds, MCP, notifications, reactions, time
 * entries, buckets, backgrounds, plugins, and unrelated `other` routes.
 */
const BACKUP_TOKEN_ALLOWLIST: Record<string, ReadonlySet<string>> = {
  tasks: new Set([
    'read_all', 'read_one', 'create', 'update', 'delete',
    'position', 'position_update', 'position_create',
    'read', 'read_update', 'read_create',
  ]),
  projects: new Set(['read_all', 'read_one', 'create', 'update', 'delete', 'users_search']),
  projects_views: new Set(['read_all', 'read_one']),
  projects_views_tasks: new Set(['read_all']),
  projects_users: new Set(['read_all', 'create', 'update', 'delete']),
  projects_teams: new Set(['read_all']),
  labels: new Set(['read_all', 'read_one', 'create', 'update', 'delete']),
  tasks_labels: new Set(['read_all', 'create', 'delete']),
  tasks_relations: new Set(['read_all', 'create', 'delete']),
  tasks_attachments: new Set(['read_all', 'read_one', 'create', 'delete']),
  tasks_comments: new Set(['read_all', 'read_one', 'create', 'update', 'delete']),
  tasks_assignees: new Set(['read_all', 'create', 'delete']),
  filters: new Set(['read_all', 'read_one']),
  other: new Set(['user', 'users', 'avatar']),
}

/**
 * Filter Vikunja's `/api/v2/routes` map down to only the route groups and actions Vicu uses.
 * Only keys the server actually advertised are kept, so older or newer servers never reject
 * unknown permission names.
 */
export function selectBackupTokenPermissions(
  routes: Record<string, Record<string, unknown>>,
): Record<string, string[]> {
  const permissions: Record<string, string[]> = {}
  for (const [group, methods] of Object.entries(routes)) {
    const allowed = BACKUP_TOKEN_ALLOWLIST[group]
    if (!allowed || !methods || typeof methods !== 'object') continue
    const keys = Object.keys(methods).filter((key) => allowed.has(key))
    if (keys.length > 0) permissions[group] = keys
  }
  return permissions
}
