// What Settings, About says about this copy of Vicu, and the text "Copy details for a bug report"
// puts on the clipboard. Pure: main (or the web host) passes what it knows. The bug report is in
// English on purpose: it is pasted into the issue tracker. It names no server address.

/** How this copy was installed, as far as the app can tell. */
export type InstallForm = 'installer' | 'mac-app' | 'appimage' | 'linux' | 'development' | 'web'

export interface AboutInfo {
  host: 'electron' | 'web'
  /** `process.platform` on the desktop; 'web' in a browser. */
  platform: string
  /** `process.arch` on the desktop ('x64', 'arm64'); empty in a browser. */
  arch: string
  /** The operating system's own version ("10.0.26200", "15.5"); empty when unknown. */
  osVersion: string
  install: InstallForm
  /** The browser, in the web version. */
  userAgent?: string
}

export function installFormOf(input: { packaged: boolean; platform: string; appImage: boolean }): InstallForm {
  if (!input.packaged) return 'development'
  if (input.platform === 'win32') return 'installer'
  if (input.platform === 'darwin') return 'mac-app'
  if (input.platform === 'linux') return input.appImage ? 'appimage' : 'linux'
  return 'installer'
}

const OS_NAMES: Record<string, string> = { win32: 'Windows', darwin: 'macOS', linux: 'Linux' }

/** The operating system's name, the same in every language; empty for a browser or an unknown one. */
export function osName(platform: string): string {
  return OS_NAMES[platform] ?? ''
}

const INSTALL_NAMES: Record<InstallForm, string> = {
  installer: 'Windows installer',
  'mac-app': 'macOS app',
  appimage: 'AppImage',
  linux: 'Linux package',
  development: 'development build',
  web: 'Vicu web',
}

/** The text for a bug report: the app, the system, how it was installed and the server's version. */
export function bugReportDetails(input: { appVersion: string; info: AboutInfo | null; vikunjaVersion: string | null }): string {
  const { appVersion, info, vikunjaVersion } = input
  const lines = [`Vicu ${appVersion}`]
  if (info?.host === 'web') {
    lines.push('Installed as: Vicu web')
    if (info.userAgent) lines.push(`Browser: ${info.userAgent}`)
  } else if (info) {
    const system = [osName(info.platform) || info.platform, info.osVersion].filter(Boolean).join(' ')
    lines.push(`System: ${[system, info.arch].filter(Boolean).join(', ')}`)
    lines.push(`Installed as: ${INSTALL_NAMES[info.install]}`)
  }
  lines.push(`Vikunja: ${vikunjaVersion || 'unknown'}`)
  return lines.join('\n')
}
