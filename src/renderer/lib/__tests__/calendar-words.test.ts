import { describe, expect, it } from 'vitest'
import { CALENDAR_ACCOUNT_PROVIDERS, ORG_APPROVAL_MESSAGE, checkOwnClient, type CalendarAccountProvider } from '../../../shared/calendar-accounts'
import { CALDAV_PRESETS, OUTLOOK_CLOSED_MESSAGE, OUTLOOK_MISSING_MESSAGE } from '../../../shared/calendar-sources'
import { EVENTKIT_DENIED_MESSAGE } from '../../../shared/calendar-eventkit'
import { CALENDAR_COLOR_NAMES, CALENDAR_COLORS, busyOnlyEvent, type CalendarEvent } from '../../../shared/calendar-events'
import {
  accountSummary,
  caldavPasswordHelp,
  caldavPresetLabel,
  caldavUserLabel,
  calendarColorName,
  calendarEventTitle,
  calendarProblemText,
  ownClientProblemText,
  signInNote,
} from '../calendar-words'

// Contract section 28: the catalog's English is the English the shared calendar rules hold.

describe('calendar texts in English equal the shared rules', () => {
  const providers = Object.keys(CALENDAR_ACCOUNT_PROVIDERS) as CalendarAccountProvider[]

  it('what an account is, and what its sign-in asks for', () => {
    for (const provider of providers) {
      const info = CALENDAR_ACCOUNT_PROVIDERS[provider]
      expect(accountSummary(provider)).toBe(info.summary)
      const permission = info.permission.charAt(0).toLowerCase() + info.permission.slice(1)
      expect(signInNote(provider)).toBe(
        `Vicu opens your browser to sign in. It asks only to ${permission} The sign-in is kept encrypted on this computer and never sent to your Vikunja server.`,
      )
    }
  })

  it('every problem with an own client', () => {
    const inputs: Array<[CalendarAccountProvider, { clientId: string; clientSecret?: string }]> = [
      ['microsoft', { clientId: '' }],
      ['microsoft', { clientId: 'has space' }],
      ['microsoft', { clientId: 'not-a-guid' }],
      ['google', { clientId: 'abc' }],
      ['google', { clientId: '1234-abcd.apps.googleusercontent.com' }],
      ['google', { clientId: '1234-abcd.apps.googleusercontent.com', clientSecret: 'a b' }],
    ]
    const seen = new Set<string>()
    for (const [provider, input] of inputs) {
      const checked = checkOwnClient(provider, input)
      expect(checked.ok).toBe(false)
      if (checked.ok) continue
      seen.add(checked.problem)
      expect(ownClientProblemText(checked.problem)).toBe(checked.error)
    }
    expect([...seen].sort()).toEqual(['badId', 'badSecret', 'googleId', 'microsoftId', 'noId', 'noSecret'])
  })

  it('the CalDAV providers', () => {
    for (const preset of CALDAV_PRESETS) {
      expect(caldavPresetLabel(preset)).toBe(preset.label)
      expect(caldavUserLabel(preset)).toBe(preset.userLabel)
      expect(caldavPasswordHelp(preset)).toBe(preset.passwordHelp)
    }
  })

  it('the colour names', () => {
    CALENDAR_COLORS.forEach((_, index) => expect(calendarColorName(index)).toBe(CALENDAR_COLOR_NAMES[index]))
  })

  it('the problems the rules name, alone or inside a longer message', () => {
    for (const message of [ORG_APPROVAL_MESSAGE, OUTLOOK_MISSING_MESSAGE, OUTLOOK_CLOSED_MESSAGE, EVENTKIT_DENIED_MESSAGE]) {
      expect(calendarProblemText(message)).toBe(message)
      expect(calendarProblemText(`Work: ${message}`)).toBe(`Work: ${message}`)
    }
    expect(calendarProblemText('The server answered 500.')).toBe('The server answered 500.')
    expect(calendarProblemText(undefined)).toBeUndefined()
  })

  it('a Busy-only title', () => {
    const event = { id: 'a', calendarId: 'c', title: 'Dentist', start: '', end: '', allDay: false, busy: true, tentative: false } as CalendarEvent
    for (const busy of [true, false]) {
      const reduced = busyOnlyEvent({ ...event, busy })
      expect(calendarEventTitle(reduced, true)).toBe(reduced.title)
    }
    expect(calendarEventTitle(event, false)).toBe('Dentist')
  })
})
