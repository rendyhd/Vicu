// Pure URL decisions for the Electron web-security guards (D-SEC-1). Nothing in
// here touches Electron, so it can be unit-tested directly. The Electron glue
// lives in web-security.ts.

import { isAllowedNoteLink } from '../shared/note-links'

/**
 * Session partition used by the OIDC sign-in and silent-reauth windows. Those
 * windows load third-party identity-provider pages, run sandboxed and expose
 * no IPC or Node APIs, so they are exempt from the app-origin navigation guards
 * (the guards would otherwise block the whole sign-in flow).
 */
export const AUTH_WINDOW_PARTITION = 'persist:oidc-auth'

/** Where the app's own pages come from. */
export interface AppOrigin {
  /** Vite dev server URL (ELECTRON_RENDERER_URL) when running `npm run dev`. */
  devServerUrl?: string | null
  /** Absolute filesystem path of the packaged renderer directory (out/renderer). */
  rendererDir?: string | null
  /** Compare packaged file paths case-insensitively (Windows and macOS). */
  caseInsensitivePaths?: boolean
}

/**
 * Schemes that may be handed to the operating system via shell.openExternal. `obsidian:` is not
 * one of them: an Obsidian address can run commands and write files, so only a task's note link in
 * one of the shapes Vicu writes is opened, and only through `isDeepLinkAllowed`.
 */
const EXTERNAL_PROTOCOLS: ReadonlySet<string> = new Set(['http:', 'https:', 'mailto:'])

function parseUrl(url: unknown): URL | null {
  if (typeof url !== 'string' || url.length === 0) return null
  try {
    return new URL(url)
  } catch {
    return null
  }
}

/**
 * True when `url` is one of the app's own pages: the dev server origin in
 * development, or a file under the packaged renderer directory in production
 * (main window, Quick Entry and Quick View all live there).
 */
export function isAppUrl(url: unknown, origin: AppOrigin): boolean {
  const parsed = parseUrl(url)
  if (!parsed) return false

  if (origin.devServerUrl) {
    const dev = parseUrl(origin.devServerUrl)
    if (!dev) return false
    return (parsed.protocol === 'http:' || parsed.protocol === 'https:') && parsed.origin === dev.origin
  }

  if (!origin.rendererDir) return false
  if (parsed.protocol !== 'file:') return false
  // Reject UNC-style file://host/share URLs: the app never loads from a host.
  if (parsed.host !== '') return false
  // Encoded separators are how a traversal would hide from the URL parser.
  if (/%2f|%5c/i.test(parsed.pathname)) return false

  // Compare decoded filesystem paths rather than URL strings, so differences in
  // how Chromium and Node percent-encode unusual characters in the install
  // path (spaces, accents, brackets) can never make the app distrust itself.
  let targetPath: string
  try {
    targetPath = decodeURIComponent(parsed.pathname)
  } catch {
    return false
  }
  // A leading slash before a drive letter is URL syntax, not part of the path.
  targetPath = targetPath.replace(/^\/(?=[A-Za-z]:)/, '')
  if (targetPath.split('/').includes('..')) return false

  let rootPath = origin.rendererDir.replace(/\\/g, '/')
  if (!rootPath.endsWith('/')) rootPath += '/'
  if (origin.caseInsensitivePaths) {
    targetPath = targetPath.toLowerCase()
    rootPath = rootPath.toLowerCase()
  }
  return targetPath.startsWith(rootPath)
}

/**
 * True when `url` may be opened in the user's default handler (browser, mail
 * client). Anything else (file:, javascript:, data:, custom schemes, obsidian:)
 * is dropped.
 */
export function isExternalAllowed(url: unknown): boolean {
  const parsed = parseUrl(url)
  return !!parsed && EXTERNAL_PROTOCOLS.has(parsed.protocol)
}

/** The `mailto:` parameters a mail client is given; anything else (`attach`, `to` ...) is dropped. */
const MAILTO_KEPT_PARAMS: ReadonlySet<string> = new Set(['subject', 'body', 'cc', 'bcc'])

/**
 * The address handed to the system for `url`: a `mailto:` link keeps only its address and the
 * `subject`, `body`, `cc` and `bcc` parameters (review S-17; some mail clients take `attach` and
 * similar parameters, which would let a link in a shared task attach a local file to a mail).
 * The kept parameters are passed on exactly as written. Every other address is returned as it is.
 */
export function safeExternalUrl(url: string): string {
  if (!/^mailto:/i.test(url)) return url
  const question = url.indexOf('?')
  if (question < 0) return url
  const address = url.slice(0, question)
  let query = url.slice(question + 1)
  const hash = query.indexOf('#')
  if (hash >= 0) query = query.slice(0, hash)
  const kept = query.split('&').filter((part) => {
    const equals = part.indexOf('=')
    const rawKey = equals < 0 ? part : part.slice(0, equals)
    try {
      return MAILTO_KEPT_PARAMS.has(decodeURIComponent(rawKey).trim().toLowerCase())
    } catch {
      return false
    }
  })
  return kept.length > 0 ? `${address}?${kept.join('&')}` : address
}

/**
 * True when the link button of a task row may open `url`: a web or mail address, or a note link in
 * one of the two shapes Vicu writes (description format, "Task links"). The marker a link is read
 * from can be written by anyone who may edit the task, so the renderer's own test is not enough:
 * main decides again before the address reaches the system.
 */
export function isDeepLinkAllowed(url: unknown): boolean {
  return isExternalAllowed(url) || isAllowedNoteLink(url)
}

export type NavigationDecision = 'allow' | 'external' | 'block'

/**
 * What to do with a main-frame navigation request: let app pages through, hand
 * allowlisted external links to the OS, drop everything else (a dropped file, a
 * javascript: URL, an unknown scheme).
 */
export function decideNavigation(url: unknown, origin: AppOrigin): NavigationDecision {
  if (isAppUrl(url, origin)) return 'allow'
  if (isExternalAllowed(url)) return 'external'
  return 'block'
}

/** Structural subset of an IPC event, so the check is testable without Electron. */
export interface SenderEventLike {
  senderFrame?: { url: string; parent?: unknown } | null
}

/**
 * IPC senders are trusted only when the calling frame is a top-level app page.
 * A null frame (already destroyed) or a subframe is rejected.
 */
export function isTrustedSender(event: SenderEventLike | null | undefined, origin: AppOrigin): boolean {
  const frame = event?.senderFrame
  if (!frame) return false
  if (frame.parent) return false
  return isAppUrl(frame.url, origin)
}
