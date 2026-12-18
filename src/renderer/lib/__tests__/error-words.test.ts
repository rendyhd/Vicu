import { describe, expect, it } from 'vitest'
import {
  CREATE_MAY_EXIST_TIMEOUT_MESSAGE,
  NOT_API_RESPONSE_MESSAGE,
  SESSION_ENDED_MESSAGE,
  TOKEN_INVALID_MESSAGE,
  TOKEN_PERMISSIONS_MESSAGE,
  answerCutOffMessage,
  isAnswerCutOff,
  isAuthError,
  isRetriableError,
  maybeCreatedMessage,
  notApiErrorMessage,
} from '../../../shared/error-classify'
import { SIGN_IN_AGAIN_PREFIX, accountProblem } from '../../../shared/calendar-accounts'
import { calendarProblemText } from '../calendar-words'
import { errorWords } from '../error-words'

// The sentences the classifiers tell failures apart by stay English where they are made. Shown,
// they come from the catalog, whose English is the same sentence (contract section 28).

const MADE_IN_ENGLISH = [
  'Vikunja is not configured. Open Settings to connect.',
  'Session expired. Please sign in again.',
  SESSION_ENDED_MESSAGE,
  TOKEN_INVALID_MESSAGE,
  TOKEN_PERMISSIONS_MESSAGE,
  'API token is invalid or expired. Check Settings or generate a new token in Vikunja.',
  'API token lacks permission. Ensure your token has read/write access to tasks and projects.',
  NOT_API_RESPONSE_MESSAGE,
  notApiErrorMessage(403),
  answerCutOffMessage('net::ERR_NETWORK_CHANGED'),
  answerCutOffMessage(''),
  'Request timed out (no answer for 10s)',
  'Upload timed out (120s)',
  'Download timed out (no data for 30s)',
  'Network error: the server could not be reached, so this change was not sent (ENETUNREACH)',
  'Network error: the comment is still waiting to be sent (ENETUNREACH)',
  'Network error: the server could not be reached',
  'Not connected (net::ERR_INTERNET_DISCONNECTED)',
  CREATE_MAY_EXIST_TIMEOUT_MESSAGE,
  maybeCreatedMessage({ error: 'boom', statusCode: 500 }) as string,
  maybeCreatedMessage({ error: 'Network error' }) as string,
  'Waiting to confirm the signed-in account',
  'The server refused the file',
]

describe('failure sentences that are matched by their wording', () => {
  it('read the same in English when shown', () => {
    for (const sentence of MADE_IN_ENGLISH) {
      expect(typeof sentence).toBe('string')
      expect(errorWords(sentence)).toBe(sentence)
      expect(errorWords(`Could not save: ${sentence}`)).toBe(`Could not save: ${sentence}`)
    }
  })

  it('leave every other message alone', () => {
    for (const message of ['', 'The label could not be added.', 'HTTP 418']) expect(errorWords(message)).toBe(message)
    expect(errorWords(null)).toBeNull()
    expect(errorWords(undefined)).toBeUndefined()
  })

  it('are still what the classifiers look for', () => {
    for (const sentence of ['Session expired. Please sign in again.', SESSION_ENDED_MESSAGE, TOKEN_INVALID_MESSAGE, TOKEN_PERMISSIONS_MESSAGE]) {
      expect(isAuthError(sentence), sentence).toBe(true)
    }
    expect(isRetriableError('Request timed out (no answer for 10s)')).toBe(true)
    expect(isAnswerCutOff(answerCutOffMessage('net::ERR_NETWORK_CHANGED'))).toBe(true)
  })

  it('a calendar account that asks for a new sign-in', () => {
    const google = `${SIGN_IN_AGAIN_PREFIX} Google no longer accepts Vicu's sign-in. It ends after 7 days while an OAuth client is in testing, or when access was removed.`
    const microsoft = `${SIGN_IN_AGAIN_PREFIX} Microsoft 365 no longer accepts Vicu's sign-in.`
    for (const message of [google, microsoft]) {
      expect(accountProblem(message)).toBe('sign-in')
      expect(calendarProblemText(message)).toBe(message)
    }
  })
})
