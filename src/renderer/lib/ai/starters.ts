import { t, type TranslationKey } from '../../../shared/i18n'
import type { StarterKind } from '../../../shared/ai/contract'

/**
 * The kind of list Ask was opened from, for its starters (docs/ai-assistant-v1.md section 5.7):
 * Today, Upcoming, the Inbox (its own view or the Inbox project), another project, or anything else.
 */
export function starterKind(pathname: string, inboxProjectId: number): StarterKind {
  if (pathname === '/today') return 'today'
  if (pathname === '/upcoming') return 'upcoming'
  if (pathname === '/inbox' || pathname === '/' || pathname === '') return 'inbox'
  const project = /^\/project\/(\d+)/.exec(pathname)
  if (project) return Number(project[1]) === inboxProjectId ? 'inbox' : 'project'
  return 'other'
}

/**
 * The starters by kind, in the fixture's order (`ask.starters`). The catalog's English is the
 * fixture's text (`starters.test.ts`); a reader of another language sees and sends the translation.
 */
export const STARTER_KEYS: Record<StarterKind, readonly TranslationKey[]> = {
  today: ['ai.starters.today1', 'ai.starters.today2'],
  upcoming: ['ai.starters.upcoming1', 'ai.starters.upcoming2'],
  inbox: ['ai.starters.inbox1', 'ai.starters.inbox2'],
  project: ['ai.starters.project1', 'ai.starters.project2'],
  other: ['ai.starters.other1', 'ai.starters.other2'],
}

/** Pro's starters, in the fixture's order (`pro.starters`). */
export const PRO_STARTER_KEYS: readonly TranslationKey[] = ['ai.starters.pro1', 'ai.starters.pro2', 'ai.starters.pro3']

/** The starters for a list in the language shown; the one tapped is sent as it is shown (5.7). */
export function startersFor(pathname: string, inboxProjectId: number): readonly string[] {
  return STARTER_KEYS[starterKind(pathname, inboxProjectId)].map((key) => t(key))
}

/** Pro's starters in the language shown. */
export function proStarters(): readonly string[] {
  return PRO_STARTER_KEYS.map((key) => t(key))
}
