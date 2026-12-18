import { t, type TranslationKey } from '../../../shared/i18n'
import type { ProWeeklyStepId, WeeklyMirror } from '../../../shared/pro/weekly'
import type { ReadinessItem } from '../../../shared/pro/portfolio'

// Pro's weekly review and readiness texts in the language shown (semantics 28). The shared rules
// keep the English the vectors pin; `weekly-words.test.ts` keeps the catalog's English equal.

const STEP_TITLES: Record<ProWeeklyStepId, TranslationKey> = {
  verdicts: 'pro.weeklySteps.titles.verdicts',
  unsent: 'pro.weeklySteps.titles.unsent',
  note: 'pro.weeklySteps.titles.note',
  escalations: 'pro.weeklySteps.titles.escalations',
  portfolio: 'pro.weeklySteps.titles.portfolio',
  value: 'pro.weeklySteps.titles.value',
}

/** The name of one of Pro's steps of the weekly review. */
export function proWeeklyStepTitle(id: ProWeeklyStepId): string {
  return t(STEP_TITLES[id])
}

/**
 * The mirror in plain words: the last seven days, who holds what, and what is still to confirm.
 * Seven days in a row always hold five workdays, so that number takes no plural of its own.
 */
export function mirrorWords(mirror: WeeklyMirror): string {
  const week = { focusDays: mirror.focusDays, workdays: mirror.workdays }
  const sentences = [
    mirror.rescues === 0
      ? t('pro.weeklySteps.mirror.tookOverNone', week)
      : t('pro.weeklySteps.mirror.tookOver', { ...week, count: mirror.rescues }),
    t('pro.weeklySteps.mirror.holds', {
      you: t('pro.weeklySteps.mirror.youHold', { count: mirror.youHold }),
      others: t('pro.weeklySteps.mirror.othersHold', { count: mirror.othersHold }),
    }),
  ]
  if (mirror.unconfirmed) sentences.push(t('pro.weeklySteps.mirror.toConfirm', { count: mirror.unconfirmed }))
  return sentences.join(' ')
}

const READINESS: Record<Exclude<ReadinessItem, 'sponsor' | 'owner'>, TranslationKey> = {
  why: 'pro.initiative.readiness.why',
  done_looks_like: 'pro.initiative.readiness.doneLooksLike',
  smallest: 'pro.initiative.readiness.smallest',
  not_doing: 'pro.initiative.readiness.notDoing',
  decision_rights: 'pro.initiative.readiness.decisionRights',
  capacity: 'pro.initiative.readiness.capacity',
  stop_if: 'pro.initiative.readiness.stopIf',
}

/** The name of a readiness item of an initiative. */
export function readinessLabel(item: ReadinessItem): string {
  if (item === 'sponsor') return t('pro.initiative.sponsor')
  if (item === 'owner') return t('pro.initiative.owner')
  return t(READINESS[item])
}
