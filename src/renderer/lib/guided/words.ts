import { t, type TranslationKey } from '../../../shared/i18n'
import {
  agoParts,
  healthParts,
  HEALTH_SEPARATOR,
  type AgendaItem,
  type AgendaItemId,
  type ProjectHealth,
  type WeeklyStepId,
} from '../../../shared/guided'

// The words of guided organizing in the language shown (contract section 28). The rules of
// src/shared/guided.ts give the parts and keep the contract's English; these write the sentence
// from the catalog where it is shown. `words.test.ts` keeps the English catalog equal to the rules.
// Call them while rendering, never at module scope: the text is for the language of that moment.

/** How long ago (14.6): "today", "3 weeks ago". */
export function agoText(days: number): string {
  const parts = agoParts(days)
  if (!('count' in parts)) return parts.unit === 'today' ? t('guided.ago.today') : t('guided.ago.yesterday')
  switch (parts.unit) {
    case 'days': return t('guided.ago.days', { count: parts.count })
    case 'weeks': return t('guided.ago.weeks', { count: parts.count })
    case 'months': return t('guided.ago.months', { count: parts.count })
    case 'years': return t('guided.ago.years', { count: parts.count })
  }
}

/** "Added 3 weeks ago" on a card. */
export function addedText(days: number): string {
  return t('guided.addedAgo', { ago: agoText(days) })
}

/** A project's health line (14.5). */
export function healthText(health: ProjectHealth): string {
  return healthParts(health).map((part) => {
    switch (part.kind) {
      case 'noOpen': return t('guided.health.noOpen')
      case 'open': return t('guided.health.open', { count: part.count })
      case 'untouched': return t('guided.health.untouched', { count: part.count, days: part.days })
      case 'overdue': return t('guided.health.overdue', { count: part.count })
      case 'nothingScheduled': return t('guided.health.nothingScheduled')
      case 'lastDone': return t('guided.health.lastDone', { ago: agoText(part.days) })
    }
  }).join(HEALTH_SEPARATOR)
}

/** The weekly review's step titles (14.7); a session's step has its session's name. */
const WEEKLY_STEP_TITLE_KEYS: Record<WeeklyStepId, TranslationKey> = {
  inbox: 'guided.sort.titles.inbox',
  mind: 'weeklyReview.stepTitles.mind',
  done: 'weeklyReview.stepTitles.done',
  overdue: 'weeklyReview.stepTitles.overdue',
  upcoming: 'weeklyReview.stepTitles.upcoming',
  review: 'guided.review.title',
  waiting: 'guided.sort.titles.waiting',
}

export function weeklyStepTitle(id: WeeklyStepId): string {
  return t(WEEKLY_STEP_TITLE_KEYS[id])
}

/** The titles of Ask's agenda (14.8): what each item opens. */
const AGENDA_TITLE_KEYS: Record<AgendaItemId, TranslationKey> = {
  inbox: 'guided.sort.titles.inbox',
  overdue: 'guided.sort.titles.overdue',
  review: 'guided.review.title',
  weekly: 'weeklyReview.title',
}

export function agendaTitle(id: AgendaItemId): string {
  return t(AGENDA_TITLE_KEYS[id])
}

/** The line under an agenda item, or null when it has none. */
export function agendaDetail(item: AgendaItem): string | null {
  if (item.id === 'inbox') return item.waiting ? t('ai.askAgenda.waitingOverWeek', { count: item.waiting }) : null
  if (item.id !== 'weekly') return null
  return item.lastDoneDays === null || item.lastDoneDays === undefined
    ? t('weeklyReview.notDoneYet')
    : t('weeklyReview.lastDone', { ago: agoText(item.lastDoneDays) })
}
