import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import '@/lib/i18n-react'
import { AboutSettings, UpdatesView } from '../AboutSettings'
import { installedReleaseNotes } from '@/lib/installed-release-notes'
import type { UpdateStatus } from '../../../../shared/update-status'

// Settings, About drawn once without a window (effects do not run): what each update state shows.
// The behaviour in the running app is left to a harness run.

const status = (over: Partial<UpdateStatus>): UpdateStatus => ({
  available: false,
  currentVersion: '3.0.2',
  latestVersion: '3.0.2',
  releaseUrl: 'https://github.com/rendyhd/vicu/releases/tag/v3.0.3',
  releaseNotes: '',
  checkedAt: Date.now(),
  ...over,
})

const draw = () => renderToStaticMarkup(<AboutSettings config={null} onChange={() => {}} />)
const updates = (value: UpdateStatus | null, skippedVersion?: string) => renderToStaticMarkup(
  <UpdatesView config={null} onChange={() => {}} onShowNotes={() => {}} status={value} skippedVersion={skippedVersion} checking={false} />,
)

beforeAll(() => {
  vi.stubGlobal('__APP_VERSION__', '3.0.2')
})

describe('Settings, About', () => {
  it('shows the version, the switch and the installed version\'s notes', () => {
    const html = draw()
    expect(html).toContain('Version 3.0.2')
    expect(html).toContain('Vicu has not checked for updates yet.')
    expect(html).toContain('Check for updates automatically')
    expect(html).toContain('role="switch"')
    expect(html).toContain(`What&#x27;s new in ${installedReleaseNotes().version}`)
    expect(html).toContain('Copy details for a bug report')
  })

  it('says when the check could not reach GitHub, and when it is up to date', () => {
    expect(updates(status({ failed: true }))).toContain('Could not reach GitHub. Try again later.')
    const html = updates(status({}))
    expect(html).toContain('Vicu is up to date')
    expect(html).toContain('Checked today')
  })

  it('shows a newer version with its notes, Download and Skip this version', () => {
    const html = updates(status({
      available: true,
      latestVersion: '3.0.3',
      publishedAt: '2026-12-12T10:00:00Z',
      releaseNotes: '# Vicu 3.0.3\n\n### Fixes\n\n- **Faster sync.** It is faster.\n',
    }))
    expect(html).toContain('Vicu 3.0.3 is available')
    expect(html).toContain('You have 3.0.2. Released')
    expect(html).toContain('Faster sync')
    expect(html).toContain('Download 3.0.3')
    expect(html).toContain('Skip this version')
    expect(html).toContain('Download opens the release page in your browser.')
  })

  it('says a skipped version is skipped', () => {
    const html = updates(status({ available: true, latestVersion: '3.0.3' }), '3.0.3')
    expect(html).toContain('You skipped this version. Vicu will tell you about the next one.')
    expect(html).not.toContain('Download 3.0.3')
  })
})
