import { useLayoutEffect, useState, type RefObject } from 'react'
import { datesStepDown, widthBesideCheckbox } from '@/lib/row-dates'

/**
 * Whether a row's date phrases step down to its meta line (design-system section 4). The phrases'
 * box is as wide in either place, so measuring it where it is cannot flip back and forth. Measured
 * again when the row changes width and when `key` (the phrases' text) changes.
 */
export function useRowDatesStepDown(
  row: RefObject<HTMLElement | null>,
  body: RefObject<HTMLElement | null>,
  dates: RefObject<HTMLElement | null>,
  key: string,
): boolean {
  const [down, setDown] = useState(false)
  useLayoutEffect(() => {
    const rowEl = row.current
    const bodyEl = body.current
    if (!rowEl || !bodyEl) return
    const measure = () => {
      const datesEl = dates.current
      setDown(datesEl ? datesStepDown(datesEl.offsetWidth, widthBesideCheckbox(rowEl, bodyEl)) : false)
    }
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(rowEl)
    return () => observer.disconnect()
  }, [row, body, dates, key])
  return down
}
