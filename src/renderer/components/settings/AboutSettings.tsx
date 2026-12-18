import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Copy, ExternalLink } from 'lucide-react'
import { api } from '@/lib/api'
import { can } from '@/lib/capabilities'
import { cn } from '@/lib/cn'
import { formatDateDisplay, formatDayMonthYear, midSentence } from '@/lib/date-display'
import { installedReleaseNotes } from '@/lib/installed-release-notes'
import { releasedOn, updateCardState, withoutAddedWebSection } from '@/lib/update-notice'
import { isUpdateCheckEnabled, type AppConfig } from '@/lib/vikunja-types'
import { useDateFormat } from '@/hooks/use-date-format'
import { Button } from '@/components/shared/Button'
import { Switch } from '@/components/shared/Switch'
import { toast } from '@/stores/toast-store'
import { checkForUpdatesNow, skipUpdateVersion, useUpdateStore, watchUpdates } from '@/stores/update-store'
import { ALL_RELEASES_URL, ReleaseHighlights, ReleaseNotesDialog } from '@/components/settings/ReleaseNotesView'
import { bugReportDetails, osName, type AboutInfo } from '../../../shared/about-details'
import { parseReleaseNotes, type ReleaseNotes } from '../../../shared/release-notes'
import type { UpdateStatus } from '../../../shared/update-status'

const NEW_ISSUE_URL = 'https://github.com/rendyhd/vicu/issues/new/choose'
const SOURCE_URL = 'https://github.com/rendyhd/vicu'
/** The privacy policy the website links to (site/index.html). */
const PRIVACY_URL = 'https://github.com/rendyhd/Vicu-Mobile/blob/main/docs/privacy-policy.md'

const APP_NAME = 'Vicu' // i18n-ignore: the app's name, the same in every language
const WEB_NAME = 'Vicu web' // i18n-ignore: the web version's name, the same in every language

const CARD = 'rounded-card border border-[var(--border-color)] bg-[var(--bg-primary)] p-5'

function openLink(url: string): void {
  void window.api.openDeepLink(url)
}

interface AboutSettingsProps {
  config: AppConfig | null
  onChange: (partial: Partial<AppConfig>) => void
}

/**
 * Settings, About (Vicu-Mobile issue 123): the version, the update check, what is new in this version and
 * the details for a bug report. The update check is desktop only; Vicu web is updated with its
 * server. The installed version's notes are carried in the build (lib/installed-release-notes.ts).
 */
export function AboutSettings({ config, onChange }: AboutSettingsProps) {
  const { t } = useTranslation()
  const [info, setInfo] = useState<AboutInfo | null>(null)
  const [serverVersion, setServerVersion] = useState<string | null>(null)
  const [shownNotes, setShownNotes] = useState<{ notes: ReleaseNotes; version: string } | null>(null)
  const installed = installedReleaseNotes()

  useEffect(() => {
    let cancelled = false
    api.getAboutInfo().then((value) => { if (!cancelled) setInfo(value) }).catch(() => {})
    api.getServerInfo().then((result) => {
      if (!cancelled && result.success && result.data.version) setServerVersion(result.data.version)
    }).catch(() => {})
    return () => { cancelled = true }
  }, [])

  // "Windows, 64-bit": the system's name with the processor's word size, when main says; the web
  // version names itself.
  const os = info ? osName(info.platform) : ''
  const platform = info?.host === 'web' ? WEB_NAME
    : !info || !os ? ''
    : info.arch === 'x64' ? t('settings.about.platform64', { os })
      : info.arch === 'arm64' ? t('settings.about.platformArm64', { os })
        : info.arch ? t('settings.about.platformArch', { os, arch: info.arch }) : os
  const server = config && !config.standalone_mode ? config.vikunja_url : ''

  const copyDetails = async () => {
    const text = bugReportDetails({ appVersion: __APP_VERSION__, info, vikunjaVersion: serverVersion })
    try {
      await navigator.clipboard.writeText(text)
      toast.success(t('settings.about.detailsCopied'))
    } catch {
      toast.error(t('settings.about.detailsNotCopied'))
    }
  }

  return (
    <>
      {/* The app: icon, name, version and system. */}
      <div className={cn(CARD, 'flex items-center gap-4')}>
        <AppIcon />
        <div className="min-w-0">
          <div className="text-card-title text-[var(--text-primary)]">{APP_NAME}</div>
          <div className="text-meta text-[var(--text-secondary)]">
            {platform
              ? t('settings.about.versionOn', { version: __APP_VERSION__, platform })
              : t('settings.about.version', { version: __APP_VERSION__ })}
          </div>
        </div>
      </div>

      <div className={CARD}>
        <h2 className="mb-3 text-sm font-semibold text-[var(--text-primary)]">{t('settings.about.updates')}</h2>
        {can('updates') ? (
          <UpdatesPanel config={config} onChange={onChange} onShowNotes={setShownNotes} />
        ) : (
          <p className="text-sm text-[var(--text-secondary)]">{t('settings.about.webUpdates')}</p>
        )}
      </div>

      <div className={CARD}>
        <h2 className="mb-3 text-sm font-semibold text-[var(--text-primary)]">
          {t('settings.about.whatsNewIn', { version: installed.version || __APP_VERSION__ })}
        </h2>
        {installed.version ? (
          <ReleaseHighlights
            notes={installed.notes}
            version={installed.version}
            onShowAll={() => setShownNotes({ notes: installed.notes, version: installed.version })}
          />
        ) : (
          <p className="text-sm text-[var(--text-secondary)]">{t('settings.about.noNotes')}</p>
        )}
        <Button variant="quiet" className="-ml-3 mt-1" onClick={() => openLink(ALL_RELEASES_URL)}>
          <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
          {t('settings.about.allReleaseNotes')}
        </Button>
      </div>

      <div className={CARD}>
        <h2 className="mb-3 text-sm font-semibold text-[var(--text-primary)]">{t('settings.about.help')}</h2>
        {server && (
          <dl className="mb-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
            <dt className="text-[var(--text-secondary)]">{t('settings.about.server')}</dt>
            <dd className="min-w-0 truncate text-[var(--text-primary)]" title={server}>{server}</dd>
            <dt className="text-[var(--text-secondary)]">{t('settings.about.vikunjaVersion')}</dt>
            <dd className="text-[var(--text-primary)]">{serverVersion ?? t('settings.about.vikunjaVersionUnknown')}</dd>
          </dl>
        )}
        <div className="flex flex-col items-start gap-1">
          <Button variant="quiet" className="-ml-3" onClick={() => void copyDetails()}>
            <Copy className="h-3.5 w-3.5" aria-hidden="true" />
            {t('settings.about.copyDetails')}
          </Button>
          <Button variant="quiet" className="-ml-3" onClick={() => openLink(NEW_ISSUE_URL)}>
            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            {t('settings.about.reportProblem')}
          </Button>
          <Button variant="quiet" className="-ml-3" onClick={() => openLink(SOURCE_URL)}>
            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            {t('settings.about.sourceCode')}
          </Button>
          <Button variant="quiet" className="-ml-3" onClick={() => openLink(PRIVACY_URL)}>
            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            {t('settings.about.privacyPolicy')}
          </Button>
        </div>
      </div>

      {shownNotes && (
        <ReleaseNotesDialog notes={shownNotes.notes} version={shownNotes.version} onClose={() => setShownNotes(null)} />
      )}
    </>
  )
}

/** The app icon, loaded when About opens: it is a 90 KB data URL (see code-splitting.test.ts). */
function AppIcon() {
  const [url, setUrl] = useState('')
  useEffect(() => {
    let cancelled = false
    void import('@/assets/vicu-logo').then(({ VICU_LOGO_DATA_URL }) => {
      if (!cancelled) setUrl(VICU_LOGO_DATA_URL)
    })
    return () => { cancelled = true }
  }, [])
  return url
    ? <img src={url} alt="" className="h-12 w-12 shrink-0" />
    : <div aria-hidden="true" className="h-12 w-12 shrink-0" />
}

/** The update check: what it last found, Check for updates, a newer version, and the switch. */
function UpdatesPanel(props: AboutSettingsProps & { onShowNotes: (shown: { notes: ReleaseNotes; version: string }) => void }) {
  const status = useUpdateStore((s) => s.status)
  const skippedVersion = useUpdateStore((s) => s.skippedVersion)
  const checking = useUpdateStore((s) => s.checking)

  useEffect(() => {
    watchUpdates()
  }, [])

  return <UpdatesView {...props} status={status} skippedVersion={skippedVersion} checking={checking} />
}

/** The Updates card's content for a given check result (exported for its test). */
export function UpdatesView({
  config,
  onChange,
  onShowNotes,
  status,
  skippedVersion,
  checking,
}: AboutSettingsProps & {
  onShowNotes: (shown: { notes: ReleaseNotes; version: string }) => void
  status: UpdateStatus | null
  skippedVersion: string | undefined
  checking: boolean
}) {
  const { t } = useTranslation()
  const format = useDateFormat()
  const state = updateCardState(status, skippedVersion, checking)
  const enabled = isUpdateCheckEnabled(config)
  const newerNotes = useMemo(
    () => (status?.available ? parseReleaseNotes(withoutAddedWebSection(status.releaseNotes)) : null),
    [status?.available, status?.releaseNotes],
  )

  const checkedLine = status?.checkedAt
    ? t('settings.about.checkedAt', {
      when: midSentence(formatDateDisplay('row', new Date(status.checkedAt), new Date(), false, format), format),
    })
    : ''

  const setEnabled = (on: boolean) => {
    onChange({ update_check_enabled: on })
    // Turned on: look now rather than in up to 12 hours.
    if (on) void checkForUpdatesNow()
  }

  return (
    <div className="space-y-4">
      {state === 'available' && status && newerNotes ? (
        <NewerVersion
          latest={status.latestVersion}
          released={releasedOn(status)}
          releaseUrl={status.releaseUrl}
          notes={newerNotes}
          onShowNotes={onShowNotes}
        />
      ) : (
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0" role="status">
            <p className="text-sm text-[var(--text-primary)]">
              {state === 'checking' ? t('settings.about.checking')
                : state === 'upToDate' ? t('settings.about.upToDate')
                  : state === 'failed' ? t('settings.about.checkFailed')
                    : state === 'skipped' ? t('settings.about.available', { version: status?.latestVersion ?? '' })
                      : t('settings.about.neverChecked')}
            </p>
            {state === 'skipped' && (
              <p className="mt-0.5 text-xs text-[var(--text-secondary)]">{t('settings.about.skipped')}</p>
            )}
            {state !== 'checking' && state !== 'never' && checkedLine && (
              <p className="mt-0.5 text-xs text-[var(--text-secondary)]">{checkedLine}</p>
            )}
          </div>
          <Button variant="secondary" onClick={() => void checkForUpdatesNow()} disabled={checking}>
            {t('settings.about.checkNow')}
          </Button>
        </div>
      )}

      <label className="flex items-start justify-between gap-4 border-t border-[var(--border-color)] pt-4">
        <span className="min-w-0">
          <span className="block text-sm text-[var(--text-primary)]">{t('settings.about.automatic')}</span>
          <span className="mt-0.5 block text-xs text-[var(--text-secondary)]">{t('settings.about.automaticNote')}</span>
        </span>
        <Switch checked={enabled} onCheckedChange={setEnabled} />
      </label>
    </div>
  )
}

/** The highlighted panel of a newer version: its date, what is new, Download and Skip this version. */
function NewerVersion({
  latest,
  released,
  releaseUrl,
  notes,
  onShowNotes,
}: {
  latest: string
  released: Date | null
  releaseUrl: string
  notes: ReleaseNotes
  onShowNotes: (shown: { notes: ReleaseNotes; version: string }) => void
}) {
  const { t } = useTranslation()
  const format = useDateFormat()
  return (
    <div className="space-y-3 rounded-card border border-accent-blue/40 bg-accent-blue/8 p-4">
      <div>
        <p className="text-sm font-semibold text-[var(--text-primary)]">{t('settings.about.available', { version: latest })}</p>
        <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
          {released
            ? t('settings.about.youHaveReleased', { version: __APP_VERSION__, date: formatDayMonthYear(released, format) })
            : t('settings.about.youHave', { version: __APP_VERSION__ })}
        </p>
      </div>
      <div>
        <h3 className="mb-1.5 text-sm font-medium text-[var(--text-primary)]">{t('settings.about.whatsNewIn', { version: latest })}</h3>
        <ReleaseHighlights notes={notes} version={latest} onShowAll={() => onShowNotes({ notes, version: latest })} />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="primary" onClick={() => openLink(releaseUrl || ALL_RELEASES_URL)}>
          {t('settings.about.download', { version: latest })}
        </Button>
        <Button variant="secondary" onClick={() => void skipUpdateVersion(latest)}>
          {t('settings.about.skip')}
        </Button>
      </div>
      <p className="text-caption text-[var(--text-secondary)]">{t('settings.about.downloadNote')}</p>
    </div>
  )
}

declare const __APP_VERSION__: string
