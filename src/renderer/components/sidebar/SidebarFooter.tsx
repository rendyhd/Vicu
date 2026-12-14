import { useEffect } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'
import { Settings } from 'lucide-react'
import { can } from '@/lib/capabilities'
import { hasNewerVersion } from '@/lib/update-notice'
import { SyncStatusButton } from '@/components/sync/SyncStatusButton'
import { useSettingsNavStore } from '@/stores/settings-nav-store'
import { useUpdateStore, watchUpdates } from '@/stores/update-store'

export function SidebarFooter() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const status = useUpdateStore((s) => s.status)
  const skippedVersion = useUpdateStore((s) => s.skippedVersion)
  // A host without the update check (the web version) is updated by its server: no dot.
  const updateAvailable = can('updates') && hasNewerVersion(status, skippedVersion)
  const versionLabel = updateAvailable
    ? t('sidebarNav.footer.aboutUpdate', { version: __APP_VERSION__, latest: status?.latestVersion ?? '' })
    : t('sidebarNav.footer.about', { version: __APP_VERSION__ })

  useEffect(() => {
    watchUpdates()
  }, [])

  // The version opens Settings, About: what is new, the update check and the details for a report.
  const openAbout = () => {
    useSettingsNavStore.getState().setTab('about')
    void navigate({ to: '/settings' })
  }

  return (
    <div className="border-t border-[var(--border-color)] px-2 py-2">
      <SyncStatusButton />
      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={() => navigate({ to: '/settings' })}
          className="flex h-7 flex-1 items-center gap-2 rounded-control px-2.5 text-xs text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
        >
          <Settings className="h-3.5 w-3.5" strokeWidth={1.8} />
          <span>{t('sidebarNav.footer.settings')}</span>
        </button>
        <button
          type="button"
          onClick={openAbout}
          className="relative flex h-7 items-center rounded-control px-2 text-caption text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          aria-label={versionLabel}
          title={versionLabel}
        >
          {`v${__APP_VERSION__}`}
          {updateAvailable && (
            <span aria-hidden="true" className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-[var(--accent-blue)]" />
          )}
        </button>
      </div>
    </div>
  )
}

declare const __APP_VERSION__: string
