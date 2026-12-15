import { useState } from 'react'
import { SelectionPill } from './SelectionPill'
import { useNavigate, useMatches } from '@tanstack/react-router'
import { useDndContext, useDndMonitor } from '@dnd-kit/core'
import { SortableContext, arrayMove, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { Pencil, Trash2, PauseCircle, User, UsersRound, Lock } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { GroupDialog } from '@/components/pro/GroupDialog'
import { LabelDialog } from '@/components/shared/LabelDialog'
import { useLabels } from '@/hooks/use-labels'
import { useLabelOrder } from '@/hooks/use-label-order'
import { useDeleteLabel } from '@/hooks/use-task-mutations'
import { useConfirmDelete } from '@/hooks/use-confirm-delete'
import { ConfirmDialog } from '@/components/shared/ConfirmDialog'
import { Menu, MenuItem, MenuRadioItem, MenuSeparator } from '@/components/overlay/Menu'
import { useSidebarStore } from '@/stores/sidebar-store'
import { cn } from '@/lib/cn'
import { focusTargetOf } from '@/lib/focus-target'
import type { Label } from '@/lib/vikunja-types'
import { normalizeHex } from '@/lib/constants'
import { usePro } from '@/hooks/use-pro'
import { useProPrefs } from '@/hooks/use-pro-prefs'

function TagListItem({
  label,
  canReorder,
  onContextMenu,
}: {
  label: Label
  canReorder: boolean
  onContextMenu: (e: React.MouseEvent, label: Label) => void
}) {
  const navigate = useNavigate()
  const matches = useMatches()
  const currentPath = matches[matches.length - 1]?.pathname ?? ''
  const isActive = currentPath === `/tag/${label.id}`
  const { active } = useDndContext()
  const activeType = (active?.data.current as Record<string, unknown>)?.type as string | undefined

  // Always a drop target for tagging dragged tasks; draggable itself only in manual label order (section 26.3).
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
    isOver,
  } = useSortable({
    id: `label-${label.id}`,
    disabled: { draggable: !canReorder, droppable: false },
    data: { type: 'label', labelId: label.id, label },
  })

  const isTaskDragOver = isOver && activeType === 'task'
  const yOnlyTransform = canReorder && transform ? { ...transform, x: 0 } : null
  const style: React.CSSProperties | undefined = canReorder
    ? {
        transform: CSS.Transform.toString(yOnlyTransform),
        transition: transition ?? undefined,
        opacity: isDragging ? 0.4 : undefined,
      }
    : undefined

  return (
    <button
      ref={setNodeRef}
      style={style}
      {...(canReorder ? attributes : {})}
      {...(canReorder ? listeners : {})}
      type="button"
      onClick={() => navigate({ to: '/tag/$labelId', params: { labelId: String(label.id) } })}
      onContextMenu={(e) => onContextMenu(e, label)}
      className={cn(
        'relative flex h-7 items-center gap-2.5 rounded-control px-2.5 text-xs transition-colors',
        isTaskDragOver
          ? 'bg-accent-blue/15 ring-1 ring-[var(--accent-blue)]'
          : isActive
            ? 'text-[var(--text-primary)]'
            : 'text-[var(--text-primary)] hover:bg-[var(--bg-hover)]',
      )}
    >
      {isActive && !isTaskDragOver && <SelectionPill />}
      <span
        className="h-2.5 w-2.5 shrink-0 rounded-full bg-[var(--text-secondary)]"
        style={normalizeHex(label.hex_color) ? { backgroundColor: normalizeHex(label.hex_color) } : undefined}
      />
      <span className="min-w-0 flex-1 truncate text-left">{label.title}</span>
    </button>
  )
}

/**
 * The labels of the LABELS block. `collapsed` (the block folded to its header) leaves out the rows
 * only: the label dialog the header's + and the command palette open lives here.
 */
export function TagList({ collapsed = false, listId }: { collapsed?: boolean; listId?: string }) {
  const { data: labels, isLoading } = useLabels()
  const { canReorder, setManualOrder } = useLabelOrder()
  const deleteLabel = useDeleteLabel()
  const { confirmDelete, dialogProps: deleteDialogProps } = useConfirmDelete()
  const { labelDialogOpen, setLabelDialogOpen } = useSidebarStore()
  // Pro (21.2, 21.5): a label on hold makes its tasks wait; a person label is someone you work with.
  const pro = usePro()
  const proPrefs = useProPrefs()
  const navigate = useNavigate()

  const [editingLabel, setEditingLabel] = useState<Label | null>(null)
  // Pro (21.16): a label that becomes a group opens the group's dialog.
  const [groupLabel, setGroupLabel] = useState<number | null>(null)
  const { t } = useTranslation()
  const [contextMenu, setContextMenu] = useState<{
    x: number
    y: number
    label: Label
    /** The row's button: the delete confirmation gives focus back here. */
    opener: HTMLElement | null
  } | null>(null)

  useDndMonitor({
    onDragEnd(event) {
      if (!canReorder || !labels) return
      const { active, over } = event
      if (!over) return
      const activeType = (active.data.current as Record<string, unknown>)?.type
      const overType = (over.data.current as Record<string, unknown>)?.type
      if (activeType !== 'label' || overType !== 'label') return

      const activeId = (active.data.current as Record<string, unknown>)?.labelId as number | undefined
      const overId = (over.data.current as Record<string, unknown>)?.labelId as number | undefined
      if (!activeId || !overId || activeId === overId) return

      const oldIndex = labels.findIndex((l) => l.id === activeId)
      const newIndex = labels.findIndex((l) => l.id === overId)
      if (oldIndex === -1 || newIndex === -1) return

      const reordered = arrayMove(labels, oldIndex, newIndex)
      setManualOrder(reordered.map((l) => l.id))
    },
  })

  const handleContextMenu = (e: React.MouseEvent, label: Label) => {
    e.preventDefault()
    setContextMenu({ x: e.clientX, y: e.clientY, label, opener: focusTargetOf(e.currentTarget) })
  }

  const handleCloseDialog = () => {
    setLabelDialogOpen(false)
    setEditingLabel(null)
  }

  if (isLoading || !labels) return null

  const sortableIds = labels.map((l) => `label-${l.id}`)

  return (
    <>
      {!collapsed && (
        <div id={listId} className="flex flex-col gap-0.5 px-2">
          <SortableContext items={sortableIds} strategy={verticalListSortingStrategy}>
            {labels.map((label) => (
              <TagListItem
                key={label.id}
                label={label}
                canReorder={canReorder}
                onContextMenu={handleContextMenu}
              />
            ))}
          </SortableContext>
        </div>
      )}

      {/* Context menu: the Menu primitive at the pointer (arrow keys, Escape, focus return, kept in the window). */}
      {contextMenu && (
        <Menu
          key={`${contextMenu.label.id}:${contextMenu.x}:${contextMenu.y}`}
          anchorPoint={{ x: contextMenu.x, y: contextMenu.y }}
          label={t('labels.menu.actions', { title: contextMenu.label.title })}
          onClose={() => setContextMenu(null)}
        >
          <MenuItem
            icon={<Pencil />}
            onSelect={() => {
              setEditingLabel(contextMenu.label)
              setLabelDialogOpen(true)
            }}
          >
            {t('labels.menu.edit')}
          </MenuItem>
          {pro.layer('availability') && (
            <MenuItem
              icon={<PauseCircle />}
              onSelect={() => void proPrefs.setLabelOnHold(contextMenu.label.id, !proPrefs.labelOnHold(contextMenu.label.id))}
            >
              {proPrefs.labelOnHold(contextMenu.label.id) ? t('labels.menu.makeActive') : t('labels.menu.putOnHold')}
            </MenuItem>
          )}
          {pro.layer('promises') && !proPrefs.isPerson(contextMenu.label.id) && !proPrefs.isPrivate(contextMenu.label.id) && (
            <MenuItem
              icon={<UsersRound />}
              onSelect={() => {
                const id = contextMenu.label.id
                if (proPrefs.isGroup(id)) void navigate({ to: '/group/$labelId', params: { labelId: String(id) } })
                else setGroupLabel(id)
              }}
            >
              {proPrefs.isGroup(contextMenu.label.id) ? t('pro.group.open') : t('pro.group.makeGroup')}
            </MenuItem>
          )}
          {pro.layer('promises') && !proPrefs.isGroup(contextMenu.label.id) && !proPrefs.isPrivate(contextMenu.label.id) && (
            <MenuItem
              icon={<User />}
              onSelect={() => void proPrefs.setPerson(contextMenu.label.id, !proPrefs.isPerson(contextMenu.label.id))}
            >
              {proPrefs.isPerson(contextMenu.label.id) ? t('labels.menu.notPerson') : t('labels.menu.isPerson')}
            </MenuItem>
          )}
          {pro.layer('promises') && !proPrefs.isPerson(contextMenu.label.id) && !proPrefs.isGroup(contextMenu.label.id) && (
            <MenuRadioItem
              icon={<Lock />}
              checked={proPrefs.isPrivate(contextMenu.label.id)}
              onSelect={() => void proPrefs.setPrivate(contextMenu.label.id, !proPrefs.isPrivate(contextMenu.label.id))}
            >
              {t('pro.topics.privateLabel')}
            </MenuRadioItem>
          )}
          {pro.on && <MenuSeparator />}
          <MenuItem
            icon={<Trash2 />}
            danger
            onSelect={async () => {
              const label = contextMenu.label
              const ok = await confirmDelete(t('labels.menu.confirmDelete'), {
                returnFocusTo: contextMenu.opener,
              })
              if (ok) {
                deleteLabel.mutate(label.id)
              }
            }}
          >
            {t('labels.menu.delete')}
          </MenuItem>
        </Menu>
      )}

      <LabelDialog
        open={labelDialogOpen}
        label={editingLabel}
        onClose={handleCloseDialog}
      />
      <ConfirmDialog {...deleteDialogProps} />
      {groupLabel !== null && (
        <GroupDialog
          label={groupLabel}
          onClose={() => setGroupLabel(null)}
          onSaved={(labelId) => void navigate({ to: '/group/$labelId', params: { labelId: String(labelId) } })}
        />
      )}
    </>
  )
}
