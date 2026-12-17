import { clusterPlace, type ClusterPlace } from '../../shared/row-dates'

/**
 * The lines a title takes and how far the last one reaches from the title's left side, read from its
 * layout. The lines a line clamp hides are laid out too, so they count.
 */
export function titleLines(title: HTMLElement): { lines: number; last: number } {
  const range = document.createRange()
  range.selectNodeContents(title)
  const rects = Array.from(range.getClientRects?.() ?? []).filter((rect) => rect.width > 0)
  if (rects.length === 0) return { lines: 0, last: 0 }
  const lineHeight = parseFloat(getComputedStyle(title).lineHeight) || 20
  const middle = (rect: DOMRect) => (rect.top + rect.bottom) / 2
  const middles = rects.map(middle).sort((a, b) => a - b)
  const lines = 1 + middles.filter((at, i) => i > 0 && at - middles[i - 1] > lineHeight / 2).length
  const lowest = middles[middles.length - 1]
  const last = Math.max(...rects.filter((rect) => lowest - middle(rect) < lineHeight / 2).map((rect) => rect.right))
  const width = last - title.getBoundingClientRect().left
  // A title of one line that is cut off says its whole width as its scroll width.
  return { lines, last: title.scrollWidth > title.clientWidth ? Math.max(width, title.scrollWidth) : width }
}

/**
 * Where a row's trailing cluster stands (design-system section 4). `title` is laid out at the full
 * width of `line`, unless the row has one title line (`maxLines` 1); so the answer is the same in
 * either place and cannot flip back and forth.
 */
export function measuredClusterPlace(title: HTMLElement, line: HTMLElement, cluster: HTMLElement, maxLines: number, short: boolean): ClusterPlace {
  const width = cluster.offsetWidth
  if (width === 0 || line.clientWidth === 0) return 'title'
  const { lines, last } = titleLines(title)
  return clusterPlace({ maxLines, lines, last: Math.ceil(last), line: line.clientWidth, cluster: width, short })
}
