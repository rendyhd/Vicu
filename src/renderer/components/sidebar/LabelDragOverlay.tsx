import { normalizeHex } from '@/lib/constants'

interface LabelDragOverlayProps {
  title: string
  hexColor?: string
}

export function LabelDragOverlay({ title, hexColor }: LabelDragOverlayProps) {
  const color = normalizeHex(hexColor)
  return (
    <div className="flex h-7 items-center gap-2.5 rounded-control border-2 border-[var(--accent-blue)] bg-[var(--bg-primary)] px-2.5 shadow-lg">
      <span
        className="h-2.5 w-2.5 shrink-0 rounded-full bg-[var(--text-secondary)]"
        style={color ? { backgroundColor: color } : undefined}
      />
      <span className="truncate text-xs font-medium text-[var(--text-primary)]">{title}</span>
    </div>
  )
}
