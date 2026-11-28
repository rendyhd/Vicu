import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Columns3 } from 'lucide-react'
import { Menu, MenuCheckItem, MenuItem, MenuSeparator } from '@/components/overlay/Menu'
import { TABLE_HEADERS } from './TaskTable'
import { TABLE_COLUMN_KEYS, readTableColumns, type TableColumnKey } from '../../../shared/pro/list-conditions'

/**
 * The table's Columns button (`table_columns`, cross-app semantics 3.8): ticks the columns shown
 * after the task's title, which keep the table's own order, and Usual columns goes back to the
 * default. The title is always shown. The choice is the list's, so it syncs with it.
 */
export function TableColumnsMenu({ value, shown, onChange }: {
  /** The list's `table_columns` as stored (absent: the usual columns). */
  value: unknown
  /** The columns the table shows now. */
  shown: readonly TableColumnKey[]
  /** The new `table_columns`; undefined goes back to the usual columns. */
  onChange: (next: TableColumnKey[] | undefined) => void
}) {
  const { t } = useTranslation()
  const button = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const toggle = (column: TableColumnKey) => {
    const on = !shown.includes(column)
    onChange(TABLE_COLUMN_KEYS.filter((key) => (key === column ? on : shown.includes(key))))
  }

  return (
    <>
      <button
        ref={button}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
        className="inline-flex items-center gap-1 rounded-control px-2 py-0.5 text-meta text-text-secondary hover:bg-bg-hover hover:text-text"
      >
        <Columns3 className="h-3.5 w-3.5" aria-hidden />
        {t('views.customList.columns')}
      </button>
      {open && (
        <Menu anchorRef={button} label={t('views.customList.columns')} placement="bottom-end" onClose={() => setOpen(false)}>
          {TABLE_COLUMN_KEYS.map((column) => (
            <MenuCheckItem key={column} checked={shown.includes(column)} keepOpen onSelect={() => toggle(column)}>
              {t(TABLE_HEADERS[column])}
            </MenuCheckItem>
          ))}
          {readTableColumns(value) !== null && (
            <>
              <MenuSeparator />
              <MenuItem onSelect={() => onChange(undefined)}>{t('views.customList.usualColumns')}</MenuItem>
            </>
          )}
        </Menu>
      )}
    </>
  )
}
