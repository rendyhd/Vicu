import { useTranslation } from 'react-i18next'
import { Button } from '@/components/shared/Button'
import { cn } from '@/lib/cn'
import { normalizeHex } from '@/lib/constants'

export const PROJECT_COLORS = [
  '#e74c3c', '#e67e22', '#f1c40f', '#2ecc71', '#1abc9c', '#3498db',
  '#9b59b6', '#e91e63', '#795548', '#607d8b', '#34495e', '#000000',
]

interface ColorFieldProps {
  value: string
  onChange: (hex: string) => void
}

/**
 * The shared colour picker for projects and custom lists: preset swatches, a live preview dot,
 * a `#hex` input and a Clear button.
 */
export function ColorField({ value, onChange }: ColorFieldProps) {
  const { t } = useTranslation()
  const preview = normalizeHex(value)

  return (
    <fieldset>
      <legend className="mb-1 block text-xs text-[var(--text-secondary)]">{t('projects.dialog.color')}</legend>
      <div className="flex flex-wrap gap-1.5">
        {PROJECT_COLORS.map((color) => (
          <button
            key={color}
            type="button"
            aria-label={color}
            aria-pressed={value.toLowerCase() === color}
            onClick={() => onChange(color)}
            className={cn(
              'h-6 w-6 rounded-full border border-black/10 transition-transform duration-fade-fast hover:scale-110 motion-reduce:hover:scale-100',
              value.toLowerCase() === color && 'ring-2 ring-[var(--text-primary)] ring-offset-1 ring-offset-[var(--bg-primary)]',
            )}
            style={{ backgroundColor: color }}
          />
        ))}
      </div>
      <div className="mt-2 flex items-center gap-2">
        <span
          aria-hidden="true"
          className="h-6 w-6 shrink-0 rounded-full border border-[var(--border-color)]"
          style={{ backgroundColor: preview || 'var(--bg-hover)' }}
        />
        <input
          type="text"
          aria-label={t('projects.dialog.colorHex')}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          // i18n-ignore: hex colour format example
          placeholder="#hex"
          className="flex-1 rounded-control border border-[var(--border-color)] bg-[var(--bg-secondary)] px-3 py-1.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-secondary)]"
        />
        {value && (
          <Button variant="quiet" onClick={() => onChange('')}>
            {t('projects.dialog.clear')}
          </Button>
        )}
      </div>
    </fieldset>
  )
}
