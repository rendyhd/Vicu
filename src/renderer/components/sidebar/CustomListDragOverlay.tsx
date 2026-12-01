import { List } from 'lucide-react'
import { normalizeHex } from '@/lib/constants'
import { listIconOrNone } from '@/lib/custom-list-icons'

interface CustomListDragOverlayProps {
  name: string
  icon?: string
  color?: string
}

export function CustomListDragOverlay({ name, icon, color }: CustomListDragOverlayProps) {
  const ItemIcon = listIconOrNone(icon, List)
  const resolvedColor = normalizeHex(color)
  return (
    <div className="flex h-8 items-center gap-2.5 rounded-control border-2 border-[var(--accent-blue)] bg-[var(--bg-primary)] px-2.5 shadow-lg">
      {ItemIcon && (
        <ItemIcon
          className="h-4 w-4 shrink-0"
          style={{ color: resolvedColor || 'var(--text-secondary)' }}
          strokeWidth={1.8}
        />
      )}
      <span className="truncate text-[13px] font-medium text-[var(--text-primary)]">{name}</span>
    </div>
  )
}
