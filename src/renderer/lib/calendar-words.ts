import { t, type TranslationKey } from '../../shared/i18n'
import { ORG_APPROVAL_MESSAGE, SIGN_IN_AGAIN_PREFIX, type CalendarAccountProvider, type OwnClientProblem } from '../../shared/calendar-accounts'
import { errorWords } from './error-words'
import { OUTLOOK_CLOSED_MESSAGE, OUTLOOK_MISSING_MESSAGE } from '../../shared/calendar-sources'
import { EVENTKIT_DENIED_MESSAGE } from '../../shared/calendar-eventkit'
import { CALENDAR_COLORS, type CalendarEvent } from '../../shared/calendar-events'

// The calendar texts the shared rules hold in English, written in the language shown (contract
// section 28). The rules keep their English: the main process compares some of these sentences to
// decide what a failure is, so they are told apart here by that same English and shown from the
// catalog. `calendar-words.test.ts` keeps the catalog's English equal to the rules'.

const SUMMARY: Record<CalendarAccountProvider, TranslationKey> = {
  microsoft: 'calendars.add.summaryMicrosoft',
  google: 'calendars.add.summaryGoogle',
}

/** What a Microsoft or Google account is, under the kind choice. */
export function accountSummary(provider: CalendarAccountProvider): string {
  return t(SUMMARY[provider])
}

const SIGN_IN_NOTE: Record<CalendarAccountProvider, TranslationKey> = {
  microsoft: 'calendars.oauth.signInNoteMicrosoft',
  google: 'calendars.oauth.signInNoteGoogle',
}

/** What the browser sign-in asks for and where the sign-in is kept. */
export function signInNote(provider: CalendarAccountProvider): string {
  return t(SIGN_IN_NOTE[provider])
}

const OWN_CLIENT: Record<OwnClientProblem, TranslationKey> = {
  noId: 'calendars.oauth.ownClient.noId',
  badId: 'calendars.oauth.ownClient.badId',
  microsoftId: 'calendars.oauth.ownClient.microsoftId',
  googleId: 'calendars.oauth.ownClient.googleId',
  noSecret: 'calendars.oauth.ownClient.noSecret',
  badSecret: 'calendars.oauth.ownClient.badSecret',
}

/** Why the form's own client does not fit. */
export function ownClientProblemText(problem: OwnClientProblem): string {
  return t(OWN_CLIENT[problem])
}

/** A CalDAV provider in the list: a brand as it is, "Other" in the language shown. */
export function caldavPresetLabel(preset: { id: string; label: string }): string {
  return preset.id === 'other' ? t('calendars.caldav.presetOther') : preset.label
}

const USER_LABEL: Record<string, TranslationKey> = {
  icloud: 'calendars.caldav.userICloud',
  fastmail: 'calendars.caldav.userFastmail',
}

/** The name of the user field for a CalDAV provider. */
export function caldavUserLabel(preset: { id: string }): string {
  return t(USER_LABEL[preset.id] ?? 'calendars.caldav.userName')
}

const PASSWORD_HELP: Record<string, TranslationKey> = {
  icloud: 'calendars.caldav.passwordICloud',
  fastmail: 'calendars.caldav.passwordFastmail',
  nextcloud: 'calendars.caldav.passwordNextcloud',
}

/** Where to make an app password for a CalDAV provider. */
export function caldavPasswordHelp(preset: { id: string }): string {
  return t(PASSWORD_HELP[preset.id] ?? 'calendars.caldav.passwordOther')
}

const COLOR_NAMES: readonly TranslationKey[] = [
  'calendars.colors.purple',
  'calendars.colors.blue',
  'calendars.colors.green',
  'calendars.colors.red',
  'calendars.colors.orange',
  'calendars.colors.teal',
]

/** The name of a calendar colour of the choice, by its place in `CALENDAR_COLORS`. */
export function calendarColorName(index: number): string {
  const key = COLOR_NAMES[index]
  return key ? t(key) : (CALENDAR_COLORS[index] ?? '')
}

const GOOGLE_TESTING = `${SIGN_IN_AGAIN_PREFIX} Google no longer accepts Vicu's sign-in. It ends after 7 days while an OAuth client is in testing, or when access was removed.`
const SIGN_IN_AGAIN = /^Sign in again: (.+) no longer accepts Vicu's sign-in\.$/

const PROBLEMS: ReadonlyArray<readonly [string, TranslationKey]> = [
  [ORG_APPROVAL_MESSAGE, 'calendars.problems.orgApproval'],
  [OUTLOOK_MISSING_MESSAGE, 'calendars.problems.outlookMissing'],
  [OUTLOOK_CLOSED_MESSAGE, 'calendars.problems.outlookClosed'],
  [EVENTKIT_DENIED_MESSAGE, 'calendars.problems.eventkitDenied'],
]

/**
 * A calendar problem as the main process reports it, in the language shown. The sentences the
 * shared rules name are replaced where they stand, so a message that wraps one keeps its other
 * words; any other message is shown as it came.
 */
export function calendarProblemText(message: string): string
export function calendarProblemText(message: string | undefined): string | undefined
export function calendarProblemText(message: string | undefined): string | undefined {
  if (!message) return message
  let text = message
  for (const [english, key] of PROBLEMS) {
    if (text.includes(english)) text = text.split(english).join(t(key))
  }
  // "Sign in again: ..." starts with the words `accountProblem` looks for, so it stays English there.
  if (text === GOOGLE_TESTING) return t('calendars.problems.signInAgainGoogleTesting')
  const signIn = SIGN_IN_AGAIN.exec(text)
  if (signIn) return t('calendars.problems.signInAgain', { provider: signIn[1], interpolation: { escapeValue: false } })
  return errorWords(text)
}

/**
 * The title to draw for a calendar's event. A Busy-only calendar's events arrive titled "Busy" or
 * "Free" (contract 20.8, done before anything is kept); that word is shown in the language shown.
 */
export function calendarEventTitle(event: Pick<CalendarEvent, 'title' | 'busy'>, busyOnly: boolean): string {
  if (!busyOnly) return event.title
  return event.busy ? t('planner.timeline.busyTitle') : t('planner.timeline.freeTitle')
}
