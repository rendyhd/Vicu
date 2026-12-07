// Small rules of the grouped lists (Today, Upcoming, Anytime, Tag, Flagged): what a section header
// counts and when a group gets a header (docs/design-system-v1.md, section headers).

/** The tasks of a group that are still open: the number a header shows, so it drops when one completes. */
export function openCount(tasks: ReadonlyArray<{ done?: boolean }>): number {
  let open = 0
  for (const task of tasks) if (!task.done) open += 1
  return open
}

/**
 * Every non-empty project group gets a header, including a group of one task. The size is the
 * number of tasks in the group, finished ones included, so completing a task never makes its
 * header vanish under the pointer.
 */
export function showsGroupHeader(tasks: ReadonlyArray<unknown>): boolean {
  return tasks.length > 0
}
