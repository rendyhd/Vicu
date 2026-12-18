import type { UpdateStatus } from '../../shared/update-status'

// What the app says about updates (Settings, About; the version button's dot; the banner). Pure,
// so the rules are tested without a window.

/** A newer version is out and the user has not skipped it: the dot and the banner show. */
export function hasNewerVersion(status: UpdateStatus | null, skippedVersion: string | undefined): boolean {
  return status?.available === true && status.latestVersion !== skippedVersion
}

/** What the Updates card of Settings, About shows. */
export type UpdateCardState = 'checking' | 'available' | 'skipped' | 'upToDate' | 'failed' | 'never'

export function updateCardState(status: UpdateStatus | null, skippedVersion: string | undefined, checking: boolean): UpdateCardState {
  if (checking) return 'checking'
  if (status?.available) return status.latestVersion === skippedVersion ? 'skipped' : 'available'
  if (status?.failed) return 'failed'
  return status ? 'upToDate' : 'never'
}

/** The release date of the newer version, or null when GitHub did not say or it cannot be read. */
export function releasedOn(status: UpdateStatus | null): Date | null {
  if (!status?.publishedAt) return null
  const date = new Date(status.publishedAt)
  return Number.isNaN(date.getTime()) ? null : date
}

/** The first words of the "Vicu web" section the release workflow adds to a release's notes (scripts/release-web.mjs). */
// i18n-ignore: matches the English text of the release notes the workflow writes
const WEB_SECTION_START = 'Vicu in a browser, as a container next to your Vikunja server'

/**
 * A GitHub release's notes without the "Vicu web" section the release workflow adds (the image and
 * the compose files, for whoever hosts Vicu web). A "Vicu web" section written in the notes file
 * itself, about the feature, stays.
 */
export function withoutAddedWebSection(markdown: string): string {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n')
  const start = lines.findIndex((line, i) =>
    /^#{2,3} Vicu web\s*$/.test(line) && (lines.slice(i + 1).find((next) => next.trim() !== '') ?? '').startsWith(WEB_SECTION_START))
  if (start < 0) return markdown
  let end = lines.findIndex((line, i) => i > start && /^#{1,3} /.test(line))
  if (end < 0) end = lines.length
  return [...lines.slice(0, start), ...lines.slice(end)].join('\n')
}
