import { useLayoutEffect, useState, type RefObject } from 'react'
import { rowDatesBelow } from '@/lib/row-dates'

/**
 * Whether a row's date phrases step down to its meta line (design-system section 4): when beside
 * the title they would cost it a line. Measured again when the row changes size and when `key`
 * changes (what the title, the phrases and the trailing cluster show).
 */
export function useRowDatesStepDown(
  row: RefObject<HTMLElement | null>,
  title: RefObject<HTMLElement | null>,
  dates: RefObject<HTMLElement | null>,
  trailing: RefObject<HTMLElement | null>,
  key: string,
): boolean {
  const [down, setDown] = useState(false)
  useLayoutEffect(() => {
    const rowEl = row.current
    if (!rowEl) return
    const measure = () => {
      const titleEl = title.current
      const datesEl = dates.current
      const trailingEl = trailing.current
      if (!titleEl || !datesEl || !trailingEl || datesEl.offsetWidth === 0) {
        setDown(false)
        return
      }
      // Beside the title the phrases take their width, and a gap when the cluster holds more.
      const others = Array.from(trailingEl.children).some((child) => child !== datesEl && (child as HTMLElement).offsetWidth > 0)
      const gap = others ? parseFloat(getComputedStyle(trailingEl).columnGap) || 0 : 0
      setDown(rowDatesBelow(titleEl, trailingEl.contains(datesEl), datesEl.offsetWidth + gap))
    }
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(rowEl)
    return () => observer.disconnect()
  }, [row, title, dates, trailing, key])
  return down
}
