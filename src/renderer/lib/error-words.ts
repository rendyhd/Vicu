import { t, type TranslationKey } from '../../shared/i18n'
import {
  ANSWER_CUT_OFF_MESSAGE,
  CREATE_MAY_EXIST_TIMEOUT_MESSAGE,
  NOT_API_RESPONSE_MESSAGE,
  SESSION_ENDED_MESSAGE,
  TOKEN_INVALID_MESSAGE,
  TOKEN_PERMISSIONS_MESSAGE,
} from '../../shared/error-classify'

// Some failure sentences are also how the app tells failures apart: the classifiers of
// `src/shared/error-classify.ts`, the offline queue and the sync loop look for their English words
// ("Session expired", "timed out", "Network error", "is not configured"). Those sentences are made
// in English wherever they are made and must stay so; a translated one would no longer be
// recognised (an expired session would stop asking for a sign-in). They are written in the
// language shown here instead, at the moment they are shown (semantics 28). Every other message of
// the main process is already made in the language shown and passes through unchanged.
// `error-words.test.ts` keeps the catalog's English equal to these sentences.

/** A sentence shown as it is, wherever it stands in a message. */
const SENTENCES: ReadonlyArray<readonly [string, TranslationKey]> = [
  // i18n-ignore: the English a classifier matches; the catalog has it for the reader
  ['Vikunja is not configured. Open Settings to connect.', 'errors.known.notConfigured'],
  [SESSION_ENDED_MESSAGE, 'errors.known.sessionEnded'],
  // i18n-ignore: the English a classifier matches; the catalog has it for the reader
  ['Session expired. Please sign in again.', 'errors.known.sessionExpired'],
  [TOKEN_INVALID_MESSAGE, 'system.api.tokenInvalid'],
  [TOKEN_PERMISSIONS_MESSAGE, 'system.api.tokenPermissions'],
  // i18n-ignore: the English a classifier matches; the catalog has it for the reader
  ['API token is invalid or expired. Check Settings or generate a new token in Vikunja.', 'errors.known.tokenInvalidCheck'],
  // i18n-ignore: the English a classifier matches; the catalog has it for the reader
  ['API token lacks permission. Ensure your token has read/write access to tasks and projects.', 'errors.known.tokenLacksPermission'],
  [NOT_API_RESPONSE_MESSAGE, 'errors.known.notApiResponse'],
  // i18n-ignore: the English a classifier matches; the catalog has it for the reader
  ['Network error: the server could not be reached, so this change was not sent (ENETUNREACH)', 'errors.known.notSent'],
  // i18n-ignore: the English a classifier matches; the catalog has it for the reader
  ['Network error: the comment is still waiting to be sent (ENETUNREACH)', 'errors.known.commentWaiting'],
  // i18n-ignore: the English a classifier matches; the catalog has it for the reader
  ['Network error: the server could not be reached', 'errors.known.unreachable'],
  // i18n-ignore: the English a classifier matches; the catalog has it for the reader
  ['Not connected (net::ERR_INTERNET_DISCONNECTED)', 'errors.known.notConnected'],
  [CREATE_MAY_EXIST_TIMEOUT_MESSAGE, 'errors.known.createTimedOut'],
  ['The server reported an error. The task may already have been created; check before retrying.', 'errors.known.createServerError'],
  ['The connection was lost. The task may already have been created; check before retrying.', 'errors.known.createConnectionLost'],
  // i18n-ignore: the English a classifier matches; the catalog has it for the reader
  ['Waiting to confirm the signed-in account', 'errors.known.waitingForAccount'],
  // i18n-ignore: the English a classifier matches; the catalog has it for the reader
  ['The server refused the file', 'errors.known.fileRefused'],
]

const escapeForPattern = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const plain = { interpolation: { escapeValue: false } }

/** A sentence with a value in it: what to look for, and how to write it. */
const PATTERNS: ReadonlyArray<readonly [RegExp, (found: RegExpExecArray) => string]> = [
  [
    /The answer did not come from your Vikunja server \(HTTP (\d+)\)\. A sign-in page of the network, a firewall or a proxy is probably in the way\./,
    (found) => t('errors.known.notApiError', { status: found[1], ...plain }),
  ],
  [
    new RegExp(`${escapeForPattern(ANSWER_CUT_OFF_MESSAGE)}(?: \\(([^)]*)\\))?\\.`),
    (found) => (found[1] ? t('errors.known.answerCutOffWith', { detail: found[1], ...plain }) : t('errors.known.answerCutOff')),
  ],
  [/Request timed out \(no answer for (\d+)s\)/, (found) => t('errors.known.requestTimedOut', { seconds: found[1] })],
  [/Upload timed out \((\d+)s\)/, (found) => t('errors.known.uploadTimedOut', { seconds: found[1] })],
  [/Download timed out \(no data for (\d+)s\)/, (found) => t('errors.known.downloadTimedOut', { seconds: found[1] })],
]

/**
 * A message for the person, with the sentences the classifiers keep in English written in the
 * language shown. A message that holds none of them comes back as it was.
 */
export function errorWords(message: string): string
export function errorWords(message: string | null | undefined): string | null | undefined
export function errorWords(message: string | null | undefined): string | null | undefined {
  if (!message) return message
  let text = message
  for (const [english, key] of SENTENCES) {
    if (text.includes(english)) text = text.split(english).join(t(key))
  }
  for (const [pattern, write] of PATTERNS) {
    const found = pattern.exec(text)
    if (found) text = text.slice(0, found.index) + write(found) + text.slice(found.index + found[0].length)
  }
  return text
}
