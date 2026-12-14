import { useEffect, useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ArrowDown, ArrowUp, GripVertical, Pencil, Plus, Trash2 } from 'lucide-react'
import { DndContext, PointerSensor, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core'
import { SortableContext, arrayMove, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { Button } from '@/components/shared/Button'
import { ConfirmDialog } from '@/components/shared/ConfirmDialog'
import { LabelDialog } from '@/components/shared/LabelDialog'
import { useConfirmDelete } from '@/hooks/use-confirm-delete'
import { useLabelOrder } from '@/hooks/use-label-order'
import { useLabels } from '@/hooks/use-labels'
import { useDeleteLabel } from '@/hooks/use-task-mutations'
import { cn } from '@/lib/cn'
import { normalizeHex } from '@/lib/constants'
import { announce } from '@/stores/announcer-store'
import type { Label } from '@/lib/vikunja-types'
import type { TranslationKey } from '../../../shared/i18n'
import { LABEL_ORDER_KEYS, parseLabelOrder, type LabelOrderKey } from '../../../shared/label-order'

const LABEL_ORDER_LABELS: Record<LabelOrderKey, TranslationKey> = {
  title: 'settings.labels.order.title',
  title_desc: 'settings.labels.order.titleDesc',
  newest: 'settings.labels.order.newest',
  oldest: 'settings.labels.order.oldest',
  manual: 'settings.labels.order.manual',
}

interface LabelRowProps {
  label: Label
  canReorder: boolean
  onEdit: () => void
  onDelete: (opener: HTMLElement | null) => void
  onMoveUp: (() => void) | null
  onMoveDown: (() => void) | null
}

function LabelSettingsRow({ label, canReorder, onEdit, onDelete, onMoveUp, onMoveDown }: LabelRowProps) {
  const { t } = useTranslation()
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
    id: label.id,
    disabled: !canReorder,
  })
  const color = normalizeHex(label.hex_color)
  const iconButtonClass = 'flex h-7 w-7 shrink-0 items-center justify-center rounded-control text-text-secondary hover:bg-bg-selected hover:text-text'

  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      data-settings-label={label.id}
      className={cn(
        'group relative flex min-h-10 items-center gap-2 border-b border-border/60 px-3 last:border-b-0 hover:bg-bg-hover',
        isDragging && 'vicu-lift z-10 bg-bg-hover',
      )}
    >
      {canReorder && (
        <button
          ref={setActivatorNodeRef}
          type="button"
          {...attributes}
          {...listeners}
          // The keyboard's way is Move up and Move down on the row.
          tabIndex={-1}
          aria-hidden="true"
          className="flex h-6 w-4 shrink-0 cursor-grab touch-none items-center justify-center text-text-secondary active:cursor-grabbing"
        >
          <GripVertical className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      )}
      <button
        type="button"
        onClick={onEdit}
        className="flex min-h-10 min-w-0 flex-1 items-center gap-2.5 text-left"
      >
        <span
          aria-hidden="true"
          className="h-2.5 w-2.5 shrink-0 rounded-full bg-[var(--text-secondary)]"
          style={color ? { backgroundColor: color } : undefined}
        />
        <span className="min-w-0 flex-1 truncate text-sm text-[var(--text-primary)]">{label.title}</span>
      </button>
      {canReorder && (
        <>
          {onMoveUp ? (
            <button
              type="button"
              data-label-move={`${label.id}:up`}
              aria-label={t('settings.labels.moveUp', { name: label.title })}
              onClick={onMoveUp}
              className={iconButtonClass}
            >
              <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          ) : (
            <span aria-hidden="true" className="h-7 w-7 shrink-0" />
          )}
          {onMoveDown ? (
            <button
              type="button"
              data-label-move={`${label.id}:down`}
              aria-label={t('settings.labels.moveDown', { name: label.title })}
              onClick={onMoveDown}
              className={iconButtonClass}
            >
              <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          ) : (
            <span aria-hidden="true" className="h-7 w-7 shrink-0" />
          )}
        </>
      )}
      <button
        type="button"
        aria-label={t('settings.labels.editLabel', { name: label.title })}
        onClick={onEdit}
        className={iconButtonClass}
      >
        <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
      <button
        type="button"
        aria-label={t('settings.labels.deleteLabel', { name: label.title })}
        onClick={(event) => onDelete(event.currentTarget)}
        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-control text-text-secondary hover:bg-bg-selected hover:text-danger"
      >
        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
    </div>
  )
}

/**
 * Settings → Projects → Labels (cross-app semantics section 26): the synced sort order for labels,
 * plus creating, editing, deleting, and (in Manual mode) reordering labels.
 */
export function LabelSettings() {
  const { t } = useTranslation()
  const selectId = useId()
  const { data: labels = [], isLoading } = useLabels()
  const { order, canReorder, setOrder, setManualOrder } = useLabelOrder()
  const deleteLabel = useDeleteLabel()
  const { confirmDelete, dialogProps: deleteDialogProps } = useConfirmDelete()
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editingLabel, setEditingLabel] = useState<Label | null>(null)
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }))
  const refocus = useRef<string | null>(null)
  const listRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!refocus.current) return
    const selector = `[data-label-move="${refocus.current}"]`
    refocus.current = null
    const button = listRef.current?.querySelector<HTMLButtonElement>(selector)
    ;(button ?? listRef.current?.querySelector<HTMLButtonElement>(
      selector.replace(/:(up|down)"/, (_, way) => `:${way === 'up' ? 'down' : 'up'}"`),
    ))?.focus()
  })

  const move = (from: number, to: number, focus?: 'up' | 'down') => {
    if (from < 0 || to < 0 || from >= labels.length || to >= labels.length || from === to) return
    const moved = labels[from]
    const next = arrayMove(labels, from, to)
    if (focus) refocus.current = `${moved.id}:${focus}`
    setManualOrder(next.map((l) => l.id))
    announce(t('settings.labels.moved', { name: moved.title, place: to + 1, total: labels.length }))
  }

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return
    const from = labels.findIndex((l) => l.id === active.id)
    const to = labels.findIndex((l) => l.id === over.id)
    move(from, to)
  }

  const handleDelete = async (label: Label, opener: HTMLElement | null) => {
    const ok = await confirmDelete(t('labels.menu.confirmDelete'), { returnFocusTo: opener })
    if (ok) deleteLabel.mutate(label.id)
  }

  return (
    <div className="overflow-hidden rounded-card border border-[var(--border-color)] bg-[var(--bg-primary)]">
      <div className="flex items-center gap-2 border-b border-[var(--border-color)] px-4 py-3">
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">{t('settings.labels.title')}</h2>
          <p className="text-xs text-[var(--text-secondary)]">
            {canReorder ? t('settings.labels.noteManual') : t('settings.labels.note')}
          </p>
        </div>
        <Button
          variant="primary"
          onClick={() => {
            setEditingLabel(null)
            setDialogOpen(true)
          }}
        >
          <Plus aria-hidden="true" className="h-3.5 w-3.5" />
          {t('settings.labels.newLabel')}
        </Button>
      </div>

      <div className="border-b border-[var(--border-color)] px-4 py-3">
        <label htmlFor={selectId} className="mb-1 block text-xs text-[var(--text-secondary)]">
          {t('settings.labels.sortBy')}
        </label>
        <select
          id={selectId}
          value={order}
          onChange={(event) => setOrder(parseLabelOrder(event.target.value))}
          className="w-full rounded-control border border-[var(--border-color)] bg-[var(--bg-secondary)] px-3 py-2 text-sm text-[var(--text-primary)]"
        >
          {LABEL_ORDER_KEYS.map((key) => (
            <option key={key} value={key}>{t(LABEL_ORDER_LABELS[key])}</option>
          ))}
        </select>
        <p className="mt-1 text-xs text-[var(--text-secondary)]">{t('settings.labels.sortNote')}</p>
      </div>

      {isLoading ? (
        <p className="px-4 py-5 text-sm text-[var(--text-secondary)]">{t('settings.labels.loading')}</p>
      ) : labels.length === 0 ? (
        <p className="px-4 py-5 text-sm text-[var(--text-secondary)]">{t('settings.labels.empty')}</p>
      ) : (
        <DndContext sensors={sensors} onDragEnd={onDragEnd}>
          <SortableContext items={labels.map((l) => l.id)} strategy={verticalListSortingStrategy}>
            <div ref={listRef} data-settings-labels>
              {labels.map((label, index) => (
                <LabelSettingsRow
                  key={label.id}
                  label={label}
                  canReorder={canReorder}
                  onEdit={() => {
                    setEditingLabel(label)
                    setDialogOpen(true)
                  }}
                  onDelete={(opener) => void handleDelete(label, opener)}
                  onMoveUp={canReorder && index > 0 ? () => move(index, index - 1, 'up') : null}
                  onMoveDown={canReorder && index < labels.length - 1 ? () => move(index, index + 1, 'down') : null}
                />
              ))}
            </div>
          </SortableContext>
        </DndContext>
      )}

      <LabelDialog
        open={dialogOpen}
        label={editingLabel}
        onClose={() => {
          setDialogOpen(false)
          setEditingLabel(null)
        }}
      />
      <ConfirmDialog {...deleteDialogProps} />
    </div>
  )
}
