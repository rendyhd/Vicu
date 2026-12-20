import { useEffect } from 'react'
import { Download, X } from 'lucide-react'
import { Trans, useTranslation } from 'react-i18next'
import { hasNewerVersion } from '@/lib/update-notice'
import { skipUpdateVersion, useUpdateStore, watchUpdates } from '@/stores/update-store'

const ALL_RELEASES_URL = 'https://github.com/rendyhd/vicu/releases'

/**
 * The line above the content while a newer version is out. Its X skips that version, like Skip
 * this version in Settings, About (stores/update-store.ts); the next version shows it again.
 */
export function UpdateBanner() {
  const { t } = useTranslation()
  const status = useUpdateStore((s) => s.status)
  const skippedVersion = useUpdateStore((s) => s.skippedVersion)

  useEffect(() => {
    watchUpdates()
  }, [])

  const update = hasNewerVersion(status, skippedVersion) ? status : null
  if (!update) return null

  return (
    <div className="flex items-center gap-3 border-b border-[var(--border-color)] bg-accent-blue/10 px-4 py-2">
      <span className="flex-1 text-xs text-[var(--text-primary)]">
        <Trans i18nKey="app.update.available" values={{ version: update.latestVersion }} components={{ version: <span className="font-medium" /> }} />
      </span>
      <a
        href="#"
        onClick={(e) => {
          e.preventDefault()
          window.api.openDeepLink(update.releaseUrl || ALL_RELEASES_URL)
        }}
        className="flex items-center gap-1 rounded-control px-2 py-1 text-xs font-medium text-[var(--accent-blue)] transition-colors hover:bg-accent-blue/20"
      >
        <Download className="h-3 w-3" />
        {t('app.update.download')}
      </a>
      <button
        type="button"
        onClick={() => {
          void skipUpdateVersion(update.latestVersion)
        }}
        className="flex h-5 w-5 items-center justify-center rounded-control text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
        aria-label={t('app.update.dismiss')}
      >
        <X className="h-3 w-3" />
      </button>
    </div>
  )
}
