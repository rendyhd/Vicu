import { describe, expect, it } from 'vitest'
import { bugReportDetails, installFormOf, osName } from '../about-details'

describe('installFormOf', () => {
  it('tells the install forms apart', () => {
    expect(installFormOf({ packaged: false, platform: 'win32', appImage: false })).toBe('development')
    expect(installFormOf({ packaged: true, platform: 'win32', appImage: false })).toBe('installer')
    expect(installFormOf({ packaged: true, platform: 'darwin', appImage: false })).toBe('mac-app')
    expect(installFormOf({ packaged: true, platform: 'linux', appImage: true })).toBe('appimage')
    expect(installFormOf({ packaged: true, platform: 'linux', appImage: false })).toBe('linux')
  })
})

describe('bugReportDetails', () => {
  it('names the app, the system, the install form and the server version', () => {
    expect(bugReportDetails({
      appVersion: '3.0.2',
      info: { host: 'electron', platform: 'win32', arch: 'x64', osVersion: '10.0.26200', install: 'installer' },
      vikunjaVersion: 'v2.4.0',
    })).toBe('Vicu 3.0.2\nSystem: Windows 10.0.26200, x64\nInstalled as: Windows installer\nVikunja: v2.4.0')
  })

  it('names the browser in the web version and says when the server version is unknown', () => {
    expect(bugReportDetails({
      appVersion: '3.0.2',
      info: { host: 'web', platform: 'web', arch: '', osVersion: '', install: 'web', userAgent: 'Firefox' },
      vikunjaVersion: null,
    })).toBe('Vicu 3.0.2\nInstalled as: Vicu web\nBrowser: Firefox\nVikunja: unknown')
    expect(bugReportDetails({ appVersion: '3.0.2', info: null, vikunjaVersion: '' })).toBe('Vicu 3.0.2\nVikunja: unknown')
  })

  it('has a name for each desktop system', () => {
    expect(osName('darwin')).toBe('macOS')
    expect(osName('web')).toBe('')
  })
})
