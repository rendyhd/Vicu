/**
 * Task link formats and builders for "Copy link" (task context menu) and Settings.
 * Pure, import-free so every tsconfig (main, web, renderer) can include it.
 */

export const COPY_LINK_FORMATS = ['vicu_deeplink', 'vikunja', 'vicu_web'] as const
export type CopyLinkFormat = (typeof COPY_LINK_FORMATS)[number]

export const DEFAULT_COPY_LINK_FORMAT: CopyLinkFormat = 'vicu_deeplink'

export function normalizeCopyLinkFormat(raw: unknown): CopyLinkFormat {
  return raw === 'vikunja' || raw === 'vicu_web' ? raw : DEFAULT_COPY_LINK_FORMAT
}

/**
 * Normalize an http(s) base URL: trims whitespace, drops trailing slashes, query and hash.
 * Returns null for empty or invalid values (non-http(s) schemes, malformed URLs).
 */
export function normalizeHttpBaseUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  if (!trimmed) return null
  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    return null
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null
  if (!parsed.hostname) return null
  const path = parsed.pathname.replace(/\/+$/, '')
  return `${parsed.origin}${path}`
}

/**
 * Parse a positive task id (1..12 digits) from a string segment (route param or URL path).
 */
export function parsePositiveTaskId(raw: unknown): number | null {
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  if (!/^\d{1,12}$/.test(trimmed)) return null
  const id = Number(trimmed)
  return Number.isSafeInteger(id) && id > 0 ? id : null
}

/**
 * Extract the task id from a Vicu web path such as `/task/42` or `/task/42/`.
 * Returns null for any other path.
 */
export function parseTaskPathId(pathname: string): number | null {
  if (typeof pathname !== 'string') return null
  const match = /^\/task\/(\d{1,12})\/?$/.exec(pathname)
  if (!match) return null
  return parsePositiveTaskId(match[1])
}

export type TaskLinkError =
  | 'unsaved_task'
  | 'missing_vikunja_url'
  | 'missing_vicu_web_url'
  | 'invalid_vicu_web_url'

export type TaskLinkResult =
  | { ok: true; url: string }
  | { ok: false; reason: TaskLinkError }

export interface BuildTaskLinkOptions {
  format: CopyLinkFormat
  /** The Vikunja web UI base URL (config.vikunja_url on desktop, or frontend_url from /api/v2/info on web). */
  vikunjaUrl?: string | null
  /** User-configured Vicu web base URL (Settings). */
  vicuWebUrl?: string | null
  /** Fallback origin when running inside Vicu web and vicuWebUrl is left blank. */
  webOrigin?: string | null
}

/**
 * Build a link for a saved server task:
 * - `vicu_deeplink`: `vicu://task/<id>`
 * - `vikunja`: `<vikunjaBase>/tasks/<id>`
 * - `vicu_web`: `<vicuWebBase>/task/<id>`
 */
export function buildTaskLink(taskId: number, options: BuildTaskLinkOptions): TaskLinkResult {
  if (!Number.isInteger(taskId) || taskId <= 0) {
    return { ok: false, reason: 'unsaved_task' }
  }

  switch (options.format) {
    case 'vicu_deeplink':
      return { ok: true, url: `vicu://task/${taskId}` }

    case 'vikunja': {
      const base = normalizeHttpBaseUrl(options.vikunjaUrl)
      if (!base) return { ok: false, reason: 'missing_vikunja_url' }
      return { ok: true, url: `${base}/tasks/${taskId}` }
    }

    case 'vicu_web': {
      const rawConfigured = typeof options.vicuWebUrl === 'string' ? options.vicuWebUrl.trim() : ''
      if (rawConfigured) {
        const base = normalizeHttpBaseUrl(rawConfigured)
        if (!base) return { ok: false, reason: 'invalid_vicu_web_url' }
        return { ok: true, url: `${base}/task/${taskId}` }
      }
      const fallback = normalizeHttpBaseUrl(options.webOrigin)
      if (!fallback) return { ok: false, reason: 'missing_vicu_web_url' }
      return { ok: true, url: `${fallback}/task/${taskId}` }
    }
  }
}
