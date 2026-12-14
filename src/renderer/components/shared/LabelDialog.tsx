import { useEffect, useId, useState } from 'react'
import { X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Dialog } from '@/components/overlay/Dialog'
import { useCreateLabel, useUpdateLabel } from '@/hooks/use-task-mutations'
import { cn } from '@/lib/cn'
import { normalizeHex } from '@/lib/constants'
import type { Label } from '@/lib/vikunja-types'

const PRESET_COLORS = [
  '#e74c3c',
  '#e67e22',
  '#f1c40f',
  '#2ecc71',
  '#1abc9c',
  '#3498db',
  '#9b59b6',
  '#e91e63',
  '#795548',
  '#607d8b',
  '#34495e',
  '#000000',
]

export function LabelDialog({
  open,
  label,
  onClose,
}: {
  open: boolean
  label: Label | null
  onClose: () => void
}) {
  const { t } = useTranslation()
  const titleId = useId()
  const [title, setTitle] = useState('')
  const [hexColor, setHexColor] = useState('')
  const createLabel = useCreateLabel()
  const updateLabel = useUpdateLabel()

  useEffect(() => {
    if (open) {
      setTitle(label?.title ?? '')
      setHexColor(normalizeHex(label?.hex_color) ?? '')
    }
  }, [open, label])

  if (!open) return null

  const handleSave = () => {
    const trimmed = title.trim()
    if (!trimmed) return

    if (label) {
      updateLabel.mutate(
        { id: label.id, label: { title: trimmed, hex_color: hexColor || undefined } },
        { onSuccess: onClose },
      )
    } else {
      createLabel.mutate(
        { title: trimmed, hex_color: hexColor || undefined },
        { onSuccess: onClose },
      )
    }
  }

  return (
    <Dialog open onClose={onClose} labelledBy={titleId} className="w-[360px]">
      <div>
        <div className="flex items-center justify-between border-b border-[var(--border-color)] px-5 py-3">
          <h2 id={titleId} className="text-sm font-semibold text-[var(--text-primary)]">
            {label ? t('labels.dialog.edit') : t('labels.dialog.new')}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('labels.dialog.close')}
            className="rounded-control p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 p-5">
          <div>
            <label className="mb-1 block text-xs text-[var(--text-secondary)]">{t('labels.dialog.name')}</label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={t('labels.dialog.namePlaceholder')}
              data-autofocus
              className="w-full rounded-control border border-[var(--border-color)] bg-[var(--bg-secondary)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-secondary)]"
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleSave()
              }}
            />
          </div>

          <div>
            <label className="mb-1 block text-xs text-[var(--text-secondary)]">{t('labels.dialog.color')}</label>
            <div className="flex flex-wrap gap-1.5">
              {PRESET_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setHexColor(c)}
                  className={cn(
                    'h-6 w-6 rounded-full transition-transform hover:scale-110 motion-reduce:hover:scale-100',
                    hexColor === c && 'ring-2 ring-[var(--text-primary)] ring-offset-1 ring-offset-[var(--bg-primary)]',
                  )}
                  style={{ backgroundColor: c }}
                />
              ))}
            </div>
            <div className="mt-2 flex items-center gap-2">
              <span
                className="h-6 w-6 shrink-0 rounded-full border border-[var(--border-color)]"
                style={{ backgroundColor: hexColor || 'var(--bg-hover)' }}
              />
              <input
                type="text"
                value={hexColor}
                onChange={(e) => setHexColor(e.target.value)}
                // i18n-ignore: hex colour format example
                placeholder="#hex"
                className="flex-1 rounded-control border border-[var(--border-color)] bg-[var(--bg-secondary)] px-3 py-1.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-secondary)]"
              />
              {hexColor && (
                <button
                  type="button"
                  onClick={() => setHexColor('')}
                  className="text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                >
                  {t('labels.dialog.clear')}
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="flex justify-end gap-2 border-t border-[var(--border-color)] px-5 py-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-control border border-[var(--border-color)] px-4 py-1.5 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)]"
          >
            {t('labels.dialog.cancel')}
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={!title.trim()}
            className={cn(
              'rounded-control px-4 py-1.5 text-xs font-medium transition-colors',
              'bg-accent-fill text-on-accent hover:bg-accent-fill/90',
              'disabled:cursor-not-allowed disabled:opacity-50',
            )}
          >
            {label ? t('labels.dialog.save') : t('labels.dialog.create')}
          </button>
        </div>
      </div>
    </Dialog>
  )
}
