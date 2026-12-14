/**
 * Where a row's date phrases sit (design-system section 4; issue rendyhd/Vicu#98). The due phrase and
 * the block phrase stay in the trailing cluster while together they take at most this share of the
 * row's width beside the checkbox; past it they step down to the start of the meta line. The value is
 * `rowDates.maxShare` in test-fixtures/design-tokens-v1.json. The phone has the same rule
 * (`RowDates.kt` in vicu-android).
 */
export const ROW_DATES_MAX_SHARE = 0.4

/** Whether date phrases `datesWidth` wide step down on a row whose width beside the checkbox is `rowWidth`. */
export function datesStepDown(datesWidth: number, rowWidth: number): boolean {
  return datesWidth > 0 && rowWidth > 0 && datesWidth > ROW_DATES_MAX_SHARE * rowWidth
}

