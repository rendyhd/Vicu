import { useLayoutEffect, useRef, useState } from 'react'
import type { ClusterPlace } from '../../shared/row-dates'
import { measuredClusterPlace } from '@/lib/row-dates'

/**
 * Where a task row's trailing cluster stands (design-system section 4), and the refs the row puts on
 * its body (`line`), its title and the cluster. Measured before the first paint, when the body or the
 * cluster changes size, and when `key` changes (what the title shows). A row of one title line with a
 * short cluster has one place, so it is never measured.
 */
export function useClusterPlace(maxLines: number, short: boolean, key: string) {
  const line = useRef<HTMLDivElement>(null)
  const title = useRef<HTMLSpanElement>(null)
  const cluster = useRef<HTMLSpanElement>(null)
  const [measured, setMeasured] = useState<ClusterPlace>('title')
  const fixed = maxLines === 1 && short
  const place = fixed ? 'title' : measured
  useLayoutEffect(() => {
    const lineEl = line.current
    const titleEl = title.current
    const clusterEl = cluster.current
    if (fixed || !lineEl || !titleEl || !clusterEl) return
    const measure = () => setMeasured(measuredClusterPlace(titleEl, lineEl, clusterEl, maxLines, short))
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(lineEl)
    observer.observe(clusterEl)
    return () => observer.disconnect()
    // The cluster is another element in its other place.
  }, [fixed, maxLines, short, key, place])
  return { place, line, title, cluster }
}
