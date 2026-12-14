import { useId } from 'react'
import { useTranslation } from 'react-i18next'
import { ExternalLink } from 'lucide-react'
import { Dialog } from '@/components/overlay/Dialog'
import { Button } from '@/components/shared/Button'
import { itemHeadline, releaseNoteItems, type ReleaseNotes } from '../../../shared/release-notes'

/** Every release's notes on GitHub. */
export const ALL_RELEASES_URL = 'https://github.com/rendyhd/vicu/releases'

/** How many highlights About lists before "All N changes". */
export const SHOWN_HIGHLIGHTS = 5

/**
 * The first highlights of a release and the button to the whole notes (Settings, About). The
 * highlights are the bold openings of the items (src/shared/release-notes.ts).
 */
export function ReleaseHighlights({ notes, version, onShowAll }: { notes: ReleaseNotes; version: string; onShowAll: () => void }) {
  const { t } = useTranslation()
  const items = releaseNoteItems(notes)
  if (items.length === 0) {
    return notes.intro ? (
      <div className="space-y-2">
        <p className="text-sm text-[var(--text-primary)]">{notes.intro.split('\n\n')[0]}</p>
      </div>
    ) : null
  }
  return (
    <div className="space-y-2">
      <ul className="list-disc space-y-1 pl-5 text-sm text-[var(--text-primary)] marker:text-[var(--text-secondary)]">
        {items.slice(0, SHOWN_HIGHLIGHTS).map((item, index) => (
          <li key={index}>{itemHeadline(item)}</li>
        ))}
      </ul>
      <Button variant="quiet" className="-ml-3" onClick={onShowAll}>
        {t('settings.about.allChanges', { count: items.length, version })}
      </Button>
    </div>
  )
}

/** A release's whole notes in the app: the intro, then each section with its items. */
export function ReleaseNotesDialog({ notes, version, onClose }: { notes: ReleaseNotes; version: string; onClose: () => void }) {
  const { t } = useTranslation()
  const titleId = useId()
  return (
    <Dialog open onClose={onClose} labelledBy={titleId} className="flex max-h-[80vh] w-[560px] max-w-[92vw] flex-col p-0">
      <h2 id={titleId} className="px-5 pb-2 pt-5 text-card-title text-[var(--text-primary)]">
        {t('settings.about.whatsNewIn', { version })}
      </h2>
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 pb-4" tabIndex={0}>
        {notes.intro.split('\n\n').filter(Boolean).map((paragraph, index) => (
          <p key={`intro-${index}`} className="text-sm text-[var(--text-primary)]">{paragraph}</p>
        ))}
        {notes.sections.map((section, index) => (
          <section key={`${index}-${section.heading}`} className="space-y-2">
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">{section.heading}</h3>
            {section.text.split('\n\n').filter(Boolean).map((paragraph, p) => (
              <p key={p} className="text-sm text-[var(--text-primary)]">{paragraph}</p>
            ))}
            {section.items.length > 0 && (
              <ul className="list-disc space-y-1.5 pl-5 text-sm text-[var(--text-primary)] marker:text-[var(--text-secondary)]">
                {section.items.map((item, i) => (
                  <li key={i} className="whitespace-pre-line">
                    {item.title ? <span className="font-medium">{item.title}</span> : null}
                    {item.title && item.body ? ' ' : null}
                    {item.title ? <span className="text-[var(--text-secondary)]">{item.body}</span> : item.body}
                  </li>
                ))}
              </ul>
            )}
          </section>
        ))}
      </div>
      <div className="flex items-center justify-between gap-3 border-t border-[var(--border-color)] px-5 py-3">
        <Button variant="quiet" className="-ml-3" onClick={() => { void window.api.openDeepLink(ALL_RELEASES_URL) }}>
          <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
          {t('settings.about.allReleaseNotes')}
        </Button>
        <Button variant="secondary" data-autofocus onClick={onClose}>{t('settings.about.close')}</Button>
      </div>
    </Dialog>
  )
}
