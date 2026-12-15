/**
 * Where a row's date phrases sit (design-system section 4; issues rendyhd/Vicu#98 and
 * rendyhd/Vicu-Mobile#137). The due phrase and the block phrase stay in the trailing cluster while
 * the title takes as many lines beside them as with the rest of the trailing cluster alone. When
 * they would give the title another line, they step down to the start of the meta line. The lines
 * are counted before the row density's limit. The vectors are `rowDates` in
 * test-fixtures/design-tokens-v1.json. The phone has the same rule (`RowDates.kt` in vicu-android).
 */
export function datesStepDown(titleLinesBeside: number, titleLinesAlone: number): boolean {
  return titleLinesBeside > titleLinesAlone
}
