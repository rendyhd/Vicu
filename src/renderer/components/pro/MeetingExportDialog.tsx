import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Copy, Download, Printer } from 'lucide-react'
import { Dialog } from '@/components/overlay/Dialog'
import { Button } from '@/components/shared/Button'
import { Checkbox } from '@/components/shared/Checkbox'
import { api } from '@/lib/api'
import { toast } from '@/stores/toast-store'
import { cn } from '@/lib/cn'
import {
  exportMeetingDocument,
  printableMeetingHtml,
  type ResolvedMeetingWeek,
} from '../../../shared/pro/leadership-meetings'

export interface MeetingExportDialogProps {
  resolved: ResolvedMeetingWeek
  weekLabel: string
  defaultKind: 'agenda' | 'minutes'
  onClose: () => void
}

/** Export a Leadership Meeting's pre-meeting Agenda or post-meeting Minutes & Actions. */
export function MeetingExportDialog({
  resolved,
  weekLabel,
  defaultKind,
  onClose,
}: MeetingExportDialogProps) {
  const { t } = useTranslation()
  const [kind, setKind] = useState<'agenda' | 'minutes'>(defaultKind)
  const [format, setFormat] = useState<'richtext' | 'markdown'>('richtext')
  const [includeNotes, setIncludeNotes] = useState(true)
  const [includeTimeboxes, setIncludeTimeboxes] = useState(true)
  const [includePrivate, setIncludePrivate] = useState(false)

  const doc = useMemo(
    () =>
      exportMeetingDocument(resolved, {
        kind,
        includeNotes,
        includeTimeboxes,
        includePrivate,
        weekLabel,
        labels: {
          agenda: t('pro.leadershipMeetings.export.agenda'),
          minutes: t('pro.leadershipMeetings.export.minutes'),
          decisions: t('pro.leadershipMeetings.export.decisions'),
          actions: t('pro.leadershipMeetings.export.actions'),
          privatePrefix: t('pro.leadershipMeetings.export.privateLabel'),
          duePrefix: t('pro.leadershipMeetings.export.due'),
        },
      }),
    [resolved, kind, includeNotes, includeTimeboxes, includePrivate, weekLabel, t],
  )

  const copy = async () => {
    const ok = format === 'markdown'
      ? await api.writeClipboardRich(doc.markdown)
      : await api.writeClipboardRich(doc.text, doc.html)
    if (!ok) {
      toast.error(t('pro.leadershipMeetings.export.copyFailed'))
      return
    }
    toast.success(
      format === 'markdown'
        ? t('pro.leadershipMeetings.export.copiedMarkdown')
        : t('pro.leadershipMeetings.export.copiedRich'),
    )
    onClose()
  }

  const downloadMd = () => {
    const blob = new Blob([doc.markdown], { type: 'text/markdown;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = doc.filename
    link.click()
    URL.revokeObjectURL(url)
    toast.success(t('pro.leadershipMeetings.export.downloaded'))
  }

  const print = async () => {
    const result = await api.printHtml(printableMeetingHtml(resolved.meeting.value.name, doc.html))
    if (!result.success) toast.error(result.error)
  }

  return (
    <Dialog
      open
      label={t('pro.leadershipMeetings.export.title')}
      onClose={onClose}
      className="w-[620px] max-w-[94vw] p-5"
    >
      <div className="mb-4 flex items-center justify-between gap-2">
        <h2 className="text-card-title text-text">
          {t('pro.leadershipMeetings.export.title')} — {resolved.meeting.value.name}
        </h2>
      </div>

      {/* Document Kind & Format Switchers */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div role="tablist" className="flex items-center gap-5 border-b border-border text-meta">
          <button
            type="button"
            role="tab"
            aria-selected={kind === 'agenda'}
            onClick={() => setKind('agenda')}
            className={cn(
              '-mb-px border-b-2 pb-1.5 transition-colors duration-fade-fast',
              kind === 'agenda' ? 'border-accent-blue font-semibold text-text' : 'border-transparent text-text-secondary hover:text-text',
            )}
          >
            {t('pro.leadershipMeetings.export.agenda')}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={kind === 'minutes'}
            onClick={() => setKind('minutes')}
            className={cn(
              '-mb-px border-b-2 pb-1.5 transition-colors duration-fade-fast',
              kind === 'minutes' ? 'border-accent-blue font-semibold text-text' : 'border-transparent text-text-secondary hover:text-text',
            )}
          >
            {t('pro.leadershipMeetings.export.minutesAndActions')}
          </button>
        </div>

        <div role="radiogroup" className="flex items-center gap-0.5 rounded-control border border-border bg-bg-hover p-0.5 text-caption">
          <button
            type="button"
            role="radio"
            aria-checked={format === 'richtext'}
            onClick={() => setFormat('richtext')}
            className={cn(
              'rounded-control px-2.5 py-1 transition-colors duration-fade-fast',
              format === 'richtext' ? 'bg-bg-page font-semibold text-text shadow-sm' : 'text-text-secondary hover:text-text',
            )}
          >
            {t('pro.leadershipMeetings.export.richText')}
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={format === 'markdown'}
            onClick={() => setFormat('markdown')}
            className={cn(
              'rounded-control px-2.5 py-1 transition-colors duration-fade-fast',
              format === 'markdown' ? 'bg-bg-page font-semibold text-text shadow-sm' : 'text-text-secondary hover:text-text',
            )}
          >
            {t('pro.leadershipMeetings.export.markdown')}
          </button>
        </div>
      </div>

      {/* Toggles */}
      <div className="mb-3 flex flex-wrap items-center gap-5 text-meta text-text-secondary">
        <label className="flex cursor-pointer items-center gap-2">
          <Checkbox checked={includeNotes} onChange={(e) => setIncludeNotes(e.target.checked)} aria-label={t('pro.leadershipMeetings.export.includeNotes')} />
          <span>{t('pro.leadershipMeetings.export.includeNotes')}</span>
        </label>
        <label className="flex cursor-pointer items-center gap-2">
          <Checkbox checked={includeTimeboxes} onChange={(e) => setIncludeTimeboxes(e.target.checked)} aria-label={t('pro.leadershipMeetings.export.includeTimeboxes')} />
          <span>{t('pro.leadershipMeetings.export.includeTimeboxes')}</span>
        </label>
        <label className="flex cursor-pointer items-center gap-2">
          <Checkbox checked={includePrivate} onChange={(e) => setIncludePrivate(e.target.checked)} aria-label={t('pro.leadershipMeetings.export.includePrivate')} />
          <span>{t('pro.leadershipMeetings.export.includePrivate')}</span>
        </label>
      </div>

      {/* Preview */}
      <div className="mb-4 max-h-[300px] overflow-y-auto rounded-card border border-border bg-bg-page p-4 text-meta text-text">
        {format === 'markdown' ? (
          <pre className="whitespace-pre-wrap font-mono text-caption text-text">{doc.markdown}</pre>
        ) : (
          <div className="space-y-3">
            <div>
              <div className="text-card-title text-text">
                {resolved.meeting.value.name} — {kind === 'minutes' ? t('pro.leadershipMeetings.export.minutes') : t('pro.leadershipMeetings.export.agenda')} ({weekLabel})
              </div>
              {resolved.meeting.value.schedule && (
                <div className="text-meta text-text-secondary">{resolved.meeting.value.schedule}</div>
              )}
            </div>

            {kind === 'minutes' && resolved.decisions.length > 0 && (
              <div className="space-y-1">
                <div className="text-group font-semibold text-text">{t('pro.leadershipMeetings.export.decisions')}</div>
                <ul className="list-disc space-y-0.5 pl-4">
                  {resolved.decisions.map((d) => <li key={d.id}>{d.text}</li>)}
                </ul>
              </div>
            )}

            {kind === 'minutes' && resolved.actions.length > 0 && (
              <div className="space-y-1">
                <div className="text-group font-semibold text-text">{t('pro.leadershipMeetings.export.actions')}</div>
                <ul className="list-disc space-y-0.5 pl-4">
                  {resolved.actions.map((a) => (
                    <li key={a.id}>
                      {a.owner && <strong>{a.owner} — </strong>}
                      {a.title}
                      {a.due && <span className="text-text-secondary"> ({a.due})</span>}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {resolved.chapters.map((ch, idx) => (
              <div key={ch.id} className="space-y-1">
                <div className="text-group font-semibold text-text">
                  {idx + 1}. {ch.title}
                  {includeTimeboxes && ch.minutes ? <span className="font-normal text-text-secondary"> ({ch.minutes}m)</span> : null}
                </div>
                <ul className="list-disc space-y-1 pl-4">
                  {ch.topics.map((topic) => (
                    <li key={topic.id}>
                      <strong>{topic.title}</strong>
                      {includeNotes && topic.notes.trim() && (
                        <div className="text-text-secondary">{topic.notes}</div>
                      )}
                      {includePrivate && topic.privateNote.trim() && (
                        <div className="italic text-status-today">
                          {t('pro.leadershipMeetings.export.privateLabel')}: {topic.privateNote}
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Footer Actions */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Button variant="secondary" onClick={downloadMd}>
            <Download className="mr-1.5 h-3.5 w-3.5" aria-hidden />
            {t('pro.leadershipMeetings.export.downloadMd')}
          </Button>
          <Button variant="secondary" onClick={() => void print()}>
            <Printer className="mr-1.5 h-3.5 w-3.5" aria-hidden />
            {t('pro.leadershipMeetings.export.print')}
          </Button>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="quiet" onClick={onClose}>{t('common.cancel')}</Button>
          <Button variant="primary" onClick={() => void copy()}>
            <Copy className="mr-1.5 h-3.5 w-3.5" aria-hidden />
            {format === 'markdown'
              ? t('pro.leadershipMeetings.export.copyMarkdown')
              : t('pro.leadershipMeetings.export.copyRich')}
          </Button>
        </div>
      </div>
    </Dialog>
  )
}
