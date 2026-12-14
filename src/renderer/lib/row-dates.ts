export { ROW_DATES_MAX_SHARE, datesStepDown } from '../../shared/row-dates'

/**
 * The width beside the checkbox of a row: from the left edge of its body to the end of its content
 * box, which holds the body and the trailing cluster.
 */
export function widthBesideCheckbox(row: HTMLElement, body: HTMLElement): number {
  const paddingRight = parseFloat(getComputedStyle(row).paddingRight) || 0
  return row.getBoundingClientRect().right - paddingRight - body.getBoundingClientRect().left
}
