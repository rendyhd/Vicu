import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { TranslationKey } from '../../../shared/i18n'
import { cn } from '@/lib/cn'
import { isWebHost } from '@/lib/capabilities'
import { useVikunjaFrontendUrl } from '@/hooks/use-vikunja-frontend-url'
import type { AppConfig, CopyLinkFormat } from '@/lib/vikunja-types'
import { normalizeCopyLinkFormat, normalizeHttpBaseUrl } from '../../../shared/task-links'

const OPTIONS: ReadonlyArray<{ value: CopyLinkFormat; label: TranslationKey }> = [
  { value: 'vicu_deeplink', label: 'settings.copyLink.vicuDeeplink' },
  { value: 'vikunja', label: 'settings.copyLink.vikunja' },
  { value: 'vicu_web', label: 'settings.copyLink.vicuWeb' },
]

// i18n-ignore: address examples, the same in every language
const EXAMPLE_VIKUNJA_BASE = 'https://vikunja.example.com'
// i18n-ignore: address examples, the same in every language
const EXAMPLE_VICU_WEB_BASE = 'https://vicu.example.com'
// i18n-ignore: address examples, the same in every language
const EXAMPLE_DEEPLINK = 'vicu://task/123'

/**
 * Which link format "Copy link" in the task right-click menu copies:
 * Vicu deep link (default), Vikunja web link, or Vicu web link (with custom base URL).
 */
export function CopyLinkSetting({
  config,
  onChange,
}: {
  config: AppConfig
  onChange: (patch: Partial<AppConfig>) => void
}) {
  const { t } = useTranslation()
  const current = normalizeCopyLinkFormat(config.copy_link_format)
  const [draftUrl, setDraftUrl] = useState(config.vicu_web_url ?? '')
  const vikunjaFrontendUrl = useVikunjaFrontendUrl(config)
  const webOrigin = isWebHost() ? normalizeHttpBaseUrl(window.location.origin) : null

  const trimmedDraft = draftUrl.trim()
  const parsedDraft = trimmedDraft ? normalizeHttpBaseUrl(trimmedDraft) : null
  const showInvalidHint = current === 'vicu_web' && trimmedDraft.length > 0 && parsedDraft === null

  const vikunjaExample = `${vikunjaFrontendUrl || EXAMPLE_VIKUNJA_BASE}/tasks/123`
  const webExample = `${parsedDraft || webOrigin || EXAMPLE_VICU_WEB_BASE}/task/123`

  const note =
    current === 'vicu_deeplink'
      ? t('settings.copyLink.vicuDeeplinkNote', { example: EXAMPLE_DEEPLINK })
      : current === 'vikunja'
        ? t('settings.copyLink.vikunjaNote', { example: vikunjaExample })
        : t('settings.copyLink.vicuWebNote', { example: webExample })

  return (
    <div>
      <label className="mb-2 block text-xs text-[var(--text-secondary)]">
        {t('settings.copyLink.label')}
      </label>
      <div className="flex flex-wrap gap-3" role="radiogroup" aria-label={t('settings.copyLink.label')}>
        {OPTIONS.map((opt) => (
          <label
            key={opt.value}
            className={cn(
              'relative flex cursor-pointer items-center gap-1.5 rounded-control border px-3 py-1.5 text-xs font-medium transition-colors',
              current === opt.value
                ? 'border-accent-blue bg-accent-blue/10 text-accent-blue'
                : 'border-[var(--border-color)] text-[var(--text-secondary)] hover:border-[var(--text-secondary)]',
            )}
          >
            <input
              type="radio"
              name="copy_link_format"
              value={opt.value}
              checked={current === opt.value}
              onChange={() => onChange({ copy_link_format: opt.value })}
              className="sr-only"
            />
            {t(opt.label)}
          </label>
        ))}
      </div>
      <p className="mt-1.5 text-xs text-[var(--text-secondary)]">{note}</p>

      {current === 'vicu_web' && (
        <div className="mt-2.5">
          <label htmlFor="vicu-web-url-input" className="mb-1 block text-xs text-[var(--text-secondary)]">
            {t('settings.copyLink.webUrlLabel')}
          </label>
          <input
            id="vicu-web-url-input"
            type="url"
            value={draftUrl}
            onChange={(e) => {
              const value = e.target.value
              setDraftUrl(value)
              onChange({ vicu_web_url: value.trim().replace(/\/+$/, '') })
            }}
            placeholder={webOrigin || EXAMPLE_VICU_WEB_BASE}
            className="w-full rounded-control border border-[var(--border-color)] bg-[var(--bg-secondary)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-secondary)]"
          />
          {showInvalidHint && (
            <p className="mt-1 text-xs text-danger">{t('settings.copyLink.webUrlInvalid')}</p>
          )}
          {!showInvalidHint && webOrigin && !trimmedDraft && (
            <p className="mt-1 text-xs text-[var(--text-secondary)]">
              {t('settings.copyLink.webUrlFallbackNote', { origin: webOrigin })}
            </p>
          )}
        </div>
      )}
    </div>
  )
}
