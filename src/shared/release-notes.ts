// Release notes as Settings, About shows them: read from the Markdown of `docs/releases/vX.Y.Z.md`
// (the installed version's file, carried in the build by scripts/release-notes-plugin.ts) or from a
// GitHub release's text, which is made from the same file. The mobile app reads its notes with the
// same rules (`util/ReleaseNotes.kt` in vicu-android); keep the two in step.
//
// What is kept: the opening paragraph, every `##` or `###` section with its bullets, and plain
// paragraphs inside a section. A bullet that starts with bold text ("**Saved filters.** Vikunja's
// ...") has that text as its title; the highlights list those titles. Left out: the parts written
// for the release page rather than the app (`isLeftOutSection`: the issues closed, "Get it",
// "Support Vicu", the changelog), the "**Full changelog:**" line and the references to issues and
// pull requests after an item ("([#122](...))"). Links keep their text; other Markdown is removed.
//
// Pure and import-free, so every tsconfig can include it.

export interface ReleaseNoteItem {
  /** The bullet's bold opening without the final full stop, or empty. */
  title: string
  body: string
}

export interface ReleaseNoteSection {
  heading: string
  /** Plain paragraphs of the section, separated by a blank line. */
  text: string
  items: ReleaseNoteItem[]
}

export interface ReleaseNotes {
  /** The version the notes are for ("3.0.2"), from the title line; empty when there is none. */
  version: string
  intro: string
  sections: ReleaseNoteSection[]
}

export const EMPTY_RELEASE_NOTES: ReleaseNotes = { version: '', intro: '', sections: [] }

const TITLE_VERSION = /\b[vV]?(\d+\.\d+(?:\.\d+)?(?:-[0-9A-Za-z.-]+)?)\b/
const BULLET = /^(\s*)[-*+]\s+(.*)$/
const HEADING = /^(#{1,6})\s+(.*?)\s*#*\s*$/
/** A bullet's bold opening (on its first line) and the rest, which may hold nested lines. */
const BOLD_LEAD = /^\*\*([^\n]+?)\*\*\s*([\s\S]*)$/

/** "([#122](https://...))" or "([#120](...), [#113](...))" after an item, with the space before it. */
const REFERENCES = /\s*\((?:\s*\[[^\]]*]\([^)]*\)\s*,?)+\s*\)/g
const LINK = /\[([^\]]*)]\([^)]*\)/g
const CODE = /`([^`]*)`/g
const EMPHASIS = /(\*\*|__)(.+?)\1/g
const ITALIC = /(?<![\w*])[*_]([^*_\s][^*_]*?)[*_](?![\w*])/g

const LEFT_OUT = ['issues and pull requests', 'get it', 'support vicu', 'changelog', 'full changelog']

/** What a short list shows for an item: its title, or the whole bullet when it has none. */
export function itemHeadline(item: ReleaseNoteItem): string {
  return item.title || item.body
}

/** Every item of the notes, in order. */
export function releaseNoteItems(notes: ReleaseNotes): ReleaseNoteItem[] {
  return notes.sections.flatMap((section) => section.items)
}

/** The headline of every item, in order. */
export function releaseNoteHighlights(notes: ReleaseNotes): string[] {
  return releaseNoteItems(notes).map(itemHeadline)
}

export function isEmptyReleaseNotes(notes: ReleaseNotes): boolean {
  return notes.intro === '' && notes.sections.every((section) => section.text === '' && section.items.length === 0)
}

/** Whether a section of the release page stays out of the app. */
export function isLeftOutSection(heading: string): boolean {
  const h = inlineText(heading).toLowerCase().trim()
  return LEFT_OUT.some((start) => h.startsWith(start))
}

/** Inline Markdown to plain text: references dropped, links to their text, emphasis and code marks removed. */
export function inlineText(text: string): string {
  return text
    .replace(REFERENCES, '')
    .replace(LINK, '$1')
    .replace(CODE, '$1')
    .replace(EMPHASIS, '$2')
    .replace(ITALIC, '$1')
    .replace(/[ \t]+/g, ' ')
    .replace(/ \n/g, '\n')
    .trim()
}

/** Strips the given characters from the end of a text (Kotlin's `trimEnd(vararg chars)`). */
function trimEndChars(text: string, chars: string): string {
  let end = text.length
  while (end > 0 && chars.includes(text[end - 1])) end--
  return text.slice(0, end)
}

export function parseReleaseNotes(markdown: string): ReleaseNotes {
  let version = ''
  let intro = ''
  const sections: ReleaseNoteSection[] = []

  let heading: string | null = null
  let skipping = false
  let sectionText = ''
  let items: ReleaseNoteItem[] = []
  let bullet: string | null = null
  let paragraph = ''

  const flushBullet = (): void => {
    if (bullet === null) return
    const raw = bullet.trim()
    bullet = null
    if (raw === '') return
    const lead = BOLD_LEAD.exec(raw)
    if (lead) {
      items.push({ title: trimEndChars(inlineText(lead[1]), '.: '), body: inlineText(lead[2]) })
    } else {
      items.push({ title: '', body: inlineText(raw) })
    }
  }

  const flushParagraph = (): void => {
    const raw = paragraph.trim()
    paragraph = ''
    if (raw === '' || raw.toLowerCase().startsWith('**full changelog')) return
    const text = inlineText(raw)
    if (text === '') return
    if (heading === null) intro = intro === '' ? text : `${intro}\n\n${text}`
    else sectionText = sectionText === '' ? text : `${sectionText}\n\n${text}`
  }

  const flushSection = (): void => {
    flushBullet()
    flushParagraph()
    if (heading !== null && !skipping && (sectionText !== '' || items.length > 0)) {
      sections.push({ heading, text: sectionText, items })
    }
    sectionText = ''
    items = []
  }

  for (const rawLine of markdown.replace(/\r\n/g, '\n').split('\n')) {
    const line = rawLine.trimEnd()
    const head = HEADING.exec(line)
    if (head) {
      const level = head[1].length
      const text = head[2]
      if (level === 1) {
        flushSection()
        if (version === '') version = TITLE_VERSION.exec(text)?.[1] ?? ''
        continue
      }
      flushSection()
      heading = inlineText(text)
      skipping = isLeftOutSection(text)
      continue
    }
    if (skipping) continue
    if (line.trim() === '') {
      flushBullet()
      flushParagraph()
      continue
    }
    const item = BULLET.exec(line)
    if (item && item[1].length < 2) {
      flushBullet()
      flushParagraph()
      bullet = item[2]
      continue
    }
    if (bullet !== null) {
      // A nested bullet or a wrapped line belongs to the item above it.
      bullet = item ? `${bullet}\n${item[2]}` : `${bullet} ${line.trim()}`
      continue
    }
    paragraph = paragraph === '' ? line.trim() : `${paragraph} ${line.trim()}`
  }
  flushSection()
  return { version, intro, sections }
}
