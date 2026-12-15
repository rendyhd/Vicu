import { datesStepDown } from '../../shared/row-dates'

export { datesStepDown }

function lineHeightOf(element: HTMLElement): number {
  const style = getComputedStyle(element)
  const lineHeight = parseFloat(style.lineHeight)
  return Number.isFinite(lineHeight) && lineHeight > 0 ? lineHeight : (parseFloat(style.fontSize) || 14) * 1.2
}

/**
 * How many lines `title` takes at `width` px, without the row's limit on its lines. Measured on a
 * hidden copy beside it, so the fonts and the marks inside the title are the real ones.
 */
export function titleLinesAt(title: HTMLElement, width: number): number {
  const parent = title.parentElement
  if (!parent) return 1
  const probe = title.cloneNode(true) as HTMLElement
  probe.removeAttribute('id')
  probe.setAttribute('aria-hidden', 'true')
  const style = probe.style
  style.setProperty('position', 'absolute')
  style.setProperty('visibility', 'hidden')
  style.setProperty('pointer-events', 'none')
  style.setProperty('left', '0')
  style.setProperty('top', '0')
  style.setProperty('display', 'block')
  style.setProperty('flex', 'none')
  style.setProperty('white-space', 'normal')
  style.setProperty('overflow', 'visible')
  style.setProperty('overflow-wrap', 'break-word')
  style.setProperty('-webkit-line-clamp', 'unset')
  style.setProperty('max-width', 'none')
  style.setProperty('width', `${Math.max(0, width)}px`)
  parent.appendChild(probe)
  const lines = Math.max(1, Math.round(probe.getBoundingClientRect().height / lineHeightOf(probe)))
  probe.remove()
  return lines
}

/**
 * Whether a row's date phrases belong on the meta line (design-system section 4): when they cost
 * the title a line. `title` is the title as it is laid out now, `datesBeside` whether the phrases
 * are in the trailing cluster now, and `room` what they take from the title's line there (their
 * width and the gap they add). Both widths are worked out from where the phrases are, so the answer
 * is the same in either place and cannot flip back and forth.
 */
export function rowDatesBelow(title: HTMLElement, datesBeside: boolean, room: number): boolean {
  if (room <= 0) return false
  const now = title.getBoundingClientRect().width
  if (now <= 0) return false
  // A title that shows whole on one line beside the dates needs no measuring.
  if (datesBeside && title.scrollWidth <= title.clientWidth && title.getBoundingClientRect().height < 1.5 * lineHeightOf(title)) {
    return false
  }
  const beside = datesBeside ? now : now - room
  const alone = datesBeside ? now + room : now
  const linesBeside = titleLinesAt(title, beside)
  // One line beside the dates cannot be more than the title takes without them.
  return linesBeside > 1 && datesStepDown(linesBeside, titleLinesAt(title, alone))
}
