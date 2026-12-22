# Shared Parser Module Specification

This document defines the exact parser behavior that BOTH Vicu (desktop) and Vicu Android must implement identically. Both apps must produce the same `ParseResult` for the same input string and the same `ParserConfig`.

The date and recurrence rules are the contract in `docs/cross-app-semantics-v1.md` section 5 (including Simplified Chinese quick-add rules in section 5.7), and the test is the shared corpus `test-fixtures/nlp-corpus-v1.json` (388 cases, reference time Tue 2026-10-06 10:00 local; both apps run the same file). If this document and the corpus disagree, the corpus wins. The desktop implementation is `src/renderer/lib/task-parser/`: there is one parser (the main window, the task title editor and Quick Entry all call it), and the date work is done by chrono-node plus the rules below.

---

## ParserConfig Interface

```typescript
type SyntaxMode = 'todoist' | 'vikunja'
type TokenType = 'date' | 'priority' | 'label' | 'project' | 'recurrence' | 'length' | 'place'
  | 'person' | 'start' | 'estimate' | 'flag' | 'request'   // Pro only

interface ParserConfig {
  enabled: boolean        // Master toggle — when false, parse() returns raw input as title, nothing extracted
  syntaxMode: SyntaxMode  // Which prefix convention to use
  bangToday?: boolean     // The `!` -> today shortcut (setting "exclamation_today", default on)
  locale?: string         // Slash-date order; defaults to the device/system locale
  suppressTypes?: TokenType[]  // Token types the user dismissed: that extractor is skipped
  pro?: boolean           // Pro's phrases (contract section 5.5); off unless true, and then nothing changes
}

const DEFAULT_PARSER_CONFIG: ParserConfig = {
  enabled: true,
  syntaxMode: 'todoist'   // Todoist is default — it's the industry standard most users already know
}
```

When `enabled` is `false`:
- `parse()` returns the input unchanged as the title with nothing extracted (callers trim it): `{ title: rawInput, dueDate: null, priority: null, labels: [], project: null, recurrence: null, tokens: [] }`
- No highlighting, no autocomplete, no preview chips
- The input field behaves as a plain text input (existing behavior before this feature)
- **Exception**: The `!` → today shortcut STILL works even when the parser is disabled (when `bangToday` is on) — it predates this feature and is an established convention in both apps. It is the same rule as when the parser is on (see "The `!` today shortcut" under Dates), so `parse()` applies it in both cases.

---

## Syntax Mode Comparison

| Feature | Todoist mode | Vikunja mode |
|---------|-------------|-------------|
| **Labels** | `@labelname` or `@"multi word"` | `*labelname` or `*"multi word"` |
| **Projects** | `#projectname` or `#"multi word"` | `+projectname` or `+"multi word"` |
| **Priority (short)** | `p1`–`p4` | `!1`–`!4` |
| **Priority (word)** | `!low` / `!med` / `!high` / `!urgent` | `!low` / `!med` / `!high` / `!urgent` |
| **Dates** | Natural language (identical) | Natural language (identical) |
| **Recurrence** | `every X`, `daily`, `weekly` (identical) | `every X`, `daily`, `weekly` (identical) |
| **`!` today shortcut** | `!` alone → today | `!` alone → today |
| **Autocomplete triggers** | `#` projects, `@` labels | `+` projects, `*` labels |
| **People (Pro)** | `$name` or `$"multi word"` | `$name` or `$"multi word"` |

### Why two modes?

Vikunja's own web frontend uses `*label`, `+project`, `!4` priority, `@assignee`. Users coming from the Vikunja web app expect this syntax. Todoist's syntax (`@label`, `#project`, `p1`–`p4`) is the wider industry standard — most task app users know it. Offering both lets users pick what feels natural.

### Priority detail by mode

**Todoist mode** (Todoist's numbering: `p1` is the most urgent):
| Input | Priority Value | Display |
|-------|---------------|---------|
| `p4` or `!low` | 1 | Low |
| `p3` or `!medium` or `!med` | 2 | Medium |
| `p2` or `!high` | 3 | High |
| `p1` or `!urgent` or `!critical` | 4 | Urgent |

**Vikunja mode:**
| Input | Priority Value | Display |
|-------|---------------|---------|
| `!1` or `!low` | 1 | Low |
| `!2` or `!medium` or `!med` | 2 | Medium |
| `!3` or `!high` | 3 | High |
| `!4` or `!urgent` or `!critical` | 4 | Urgent |

The `!word` forms (`!low`, `!high`, etc.) work in BOTH modes. Only the short numeric form differs (`p1` vs `!1`).

`p1`–`p4` and the `!word` forms are read in any case (`P1`, `!High`): a phone's keyboard capitalizes the first word of a task. The token is still a whole word, so `P2P` stays in the title.

**Critical: a lone `!` (no letter or digit immediately after it) means "today" in both modes** (full rule under Dates). The priority extractor must require a digit (`!1`–`!4`) or a known word (`!low`, `!med`, `!high`, `!urgent`) immediately after the `!`.

---

## ParseResult Interface

```typescript
interface ParseResult {
  title: string              // Cleaned task title (all tokens removed)
  dueDate: Date | null       // Extracted due date; its time of day only counts when dueHasTime is true
  dueHasTime: boolean        // The text named a time ("3pm", "14:30", "in 2 hours"): chrono start.isCertain('hour')
  priority: 1 | 2 | 3 | 4 | null  // Vikunja priority (1=low, 2=medium, 3=high, 4=urgent)
  labels: string[]           // Label names (prefix stripped)
  project: string | null     // Project name (prefix stripped)
  recurrence: {
    interval: number
    unit: 'day' | 'week' | 'month' | 'year'   // singular, as in the corpus
  } | null
  place: {                   // "when I get home" for a saved place (contract section 5.3)
    place: { id: string; name: string }
    trigger: 'arrive' | 'leave'
  } | null
  // Pro (contract section 5.5), only with config.pro; otherwise null / false
  person: { id: number; mine: boolean }        // "Jan:" or "$Jan" (theirs), "for Jan:" or "for $Jan" (mine)
    | { id: null; name: string; mine: boolean }  // "$Lalith" naming nobody yet: a new person, made on save
    | null
  requester: { id: number } | { id: null; name: string } | null  // "$Jan site list for $Priya": who it was promised to
  checkOn: string | null     // "check on 3 feb" with a person: the local day to look at the promise (YYYY-MM-DD)
  start: Date | null         // "starts monday": a start date, local midnight without a time
  estimate: number | null    // "~1h30": minutes
  flag: boolean              // "!flag"
  request: boolean           // "req:" at the start
  rawInput: string           // Original input for debugging
  tokens: ParsedToken[]      // All detected tokens with positions (for highlighting)
}

interface ParsedToken {
  type: TokenType
  value: string              // The matched text in the input (including prefix character)
  start: number              // Start index in rawInput
  end: number                // End index in rawInput
  display: string            // Human-readable (e.g., "Tomorrow 3:00 PM", "High", "shopping")
}
```

---

## parse() Function Signature

```typescript
export function parse(
  input: string,
  config: ParserConfig = DEFAULT_PARSER_CONFIG,
  reference: Date = new Date(),  // "now": relative dates and the `!` shortcut; tests pass the corpus reference
  places: { id: string; name: string }[] = [],  // saved places a place phrase may name; none reads no place
  people: { id: number; title: string; aliases?: string[] }[] = []  // Pro's people "Jan:" and "$Jan" may name
): ParseResult
```

- When `config.enabled === false`: return with the input as the title and empty fields. Exception: still apply the `!` shortcut (when `config.bangToday`).
- When `config.enabled === true`: run extractors using prefix characters from `config.syntaxMode`.
- When a type is in `config.suppressTypes`: skip that extractor (its text stays in the title).

---

## Extractor Configuration by Mode

```typescript
interface SyntaxPrefixes {
  label: string     // '@' or '*'
  project: string   // '#' or '+'
}

function getPrefixes(mode: SyntaxMode): SyntaxPrefixes {
  switch (mode) {
    case 'todoist':  return { label: '@', project: '#' }
    case 'vikunja':  return { label: '*', project: '+' }
  }
}
```

Each extractor receives the appropriate prefix and builds its regex dynamically:

### Labels extractor
```typescript
// Todoist: /@"([^"]+)"|@(\p{L}[\p{L}\p{M}\p{N}_-]*)/gu
// Vikunja: /\*"([^"]+)"|\*(\p{L}[\p{L}\p{M}\p{N}_-]*)/gu
// Unquoted labels start with a Unicode letter and may continue with letters, combining marks, digits, `_` or `-`
function buildLabelRegex(prefix: string): RegExp {
  const escaped = prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`(?:^|(?<=\\s))${escaped}"([^"]+)"|(?:^|(?<=\\s))${escaped}(\\p{L}[\\p{L}\\p{M}\\p{N}_-]*)`, 'gu')
}
```

### Projects extractor
```typescript
// Todoist: /#"([^"]+)"|#(\p{L}[\p{L}\p{M}\p{N}_-]*)/gu
// Vikunja: /\+"([^"]+)"|\+(\p{L}[\p{L}\p{M}\p{N}_-]*)/gu
// CRITICAL: Only match prefix followed by a Unicode LETTER (not digit) — prevents #142 or +5 from matching
function buildProjectRegex(prefix: string): RegExp {
  const escaped = prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`(?:^|(?<=\\s))${escaped}"([^"]+)"|(?:^|(?<=\\s))${escaped}(\\p{L}[\\p{L}\\p{M}\\p{N}_-]*)`, 'gu')
}
```

### Priority extractor
```typescript
function buildPriorityPatterns(mode: SyntaxMode): Array<{ regex: RegExp; value: 1|2|3|4 }> {
  // Word-based priorities — work in BOTH modes
  const wordPatterns = [
    { regex: /\b!low\b/i, value: 1 as const },
    { regex: /\b!med(ium)?\b/i, value: 2 as const },
    { regex: /\b!high\b/i, value: 3 as const },
    { regex: /\b!(urgent|critical)\b/i, value: 4 as const },
  ]
  
  if (mode === 'todoist') {
    // Todoist: p1-p4
    return [
      { regex: /\bp1\b/i, value: 1 },
      { regex: /\bp2\b/i, value: 2 },
      { regex: /\bp3\b/i, value: 3 },
      { regex: /\bp4\b/i, value: 4 },
      ...wordPatterns
    ]
  } else {
    // Vikunja: !1-!4 (must have digit immediately after !)
    return [
      { regex: /\b!1\b/, value: 1 },
      { regex: /\b!2\b/, value: 2 },
      { regex: /\b!3\b/, value: 3 },
      { regex: /\b!4\b/, value: 4 },
      ...wordPatterns
    ]
  }
}
```

---

## Parsing Order (Critical)

The parser MUST extract tokens in this exact order:

0. **Pro** (only with `config.pro`, contract section 5.5): `req:` at the start, then a person's `Jan:` / `for Jan:` at the start (else two `$` phrases of which exactly one follows `for`: the owner and who it was promised to; else the first `$Jan` / `for $Jan`), then `!flag`, then `~1h30`
0. **Place** ("when I get home" for a saved place, contract section 5.3) — only when places are passed
1. **Labels** (prefix-based: `@` or `*`) — extract and remove first
2. **Projects** (prefix-based: `#` or `+`) — extract and remove
3. **Priority** (mode-dependent short form + shared word form) — extract and remove
4. **Recurrence** (`every ...`, `daily`, `weekly`, etc.) — extract and remove
5. **Start date** (Pro only): `starts` and the date phrase right after it, read by the date rules and never as the due date. Then, only when a person was read, **check date**: `check on` and the date phrase right after it, kept as a local day and never as the due date
5. **Dates** (the date rules below on the remaining text) — extract and remove
6. **`!` today shortcut** — on the title that is left, when no date was found
7. **Title** — everything remaining, trimmed and collapsed whitespace

This order matters because:
- Prefix markers are unambiguous — grab them first
- In Vikunja mode, `!3` (priority) must be extracted BEFORE the date extractor sees `!`
- Recurrence must be extracted BEFORE dates because "every monday" contains "monday" (the weekday is then used as the due date, see Recurrence)
- Dates run after the other tokens so their text can't produce false dates
- The place phrase goes first so none of its words ("when I'm at work") is read as anything else

---

## Dates — identical in both modes

Contract: `docs/cross-app-semantics-v1.md` section 5.1; corpus: `test-fixtures/nlp-corpus-v1.json`. Dates are parsed with chrono-node (`forwardDate: true`) plus the rules below. Text already taken by labels, projects, priority and recurrence is invisible to the date parser, and it splits a date phrase (see More than one date).

- Natural language: `today`, `tomorrow`, weekday names, `this <weekday>`, `next <weekday>`, `<weekday> this week`, `<weekday> next week`, `next week`, `next month`, `in 3 days`, `in 2 weeks`
- Specific dates: `jan 15`, `15 jan`, `march 3rd`, `10/15`, `2026-10-15`
- With time: `tomorrow at 3pm`, `next friday 14:00`, `jan 15 9:30am`, `wed 3pm`
- Relative times: `in 2 hours`, `in 30 minutes` (the exact time)
- Special shortcut: the `!` today shortcut (below)
- Simplified Chinese dates, times, recurrences, durations, full-width triggers and Chinese priority words: see `docs/cross-app-semantics-v1.md` section 5.7.

### Weekdays

- A bare weekday or `this <weekday>` is the next occurrence on or after today (today included). A date-only phrase is judged against the start of the day, so "tuesday" typed on a Tuesday afternoon is today, not next week.
- `next <weekday>` is that weekday in the following week: a Monday-start week, or the account's week start (contract section 2.1; a corpus case's `weekStart`). Tue 2026-10-06: `next friday` = 2026-10-16; Sun 2026-10-04: `next monday` = 2026-10-05; with weeks that start on Sunday, Tue 2026-10-06: `next sunday` = 2026-10-11. chrono counts Monday weeks, so any other week start is counted in `extract-dates.ts` (`inNextWeek`).
- `<weekday> this week` and `<weekday> next week` are one phrase, the same as `this <weekday>` and `next <weekday>` ("Meet friday next week" is 2026-10-16). chrono reads them that way itself.
- `next week` is the Monday in the following week, counted by the week start (`nextWeekDay`; chrono itself says "in 7 days"; do not use that). `next month` is the same day next month.
- **Short names** (`mon`, `tue`, `tues`, `wed`, `thu`, `thur`, `thurs`, `fri`, `sat`, `sun`) only count as dates when the previous word is `on`, `next`, `this`, `by`, `due` or `every`, when a time (`mon 9am`, `wed at 3pm`, `fri 14:00`), the name of a time of day (`fri morning`), `this week` or `next week` follows, or when they are the last word once labels, projects, priorities and other text the parser took are out ("Call mom mon", "Pay rent fri @home p2"). The last word does not count right after `the`, `and`, `or`, `&`, `to`, `until`, `till`, `through` or a dash ("Sit in the sun", "Trip fri to sun"). Otherwise they are plain words: "Buy sun cream", "Notes we sat on", "Plan wed anniversary" and "Appeler mon frère" have no date. Full weekday names always count.
- `weekend` and `weekday` are words, not dates: "Plan the weekend" has no date. (chrono reads them as Saturday and the next working day; desktop blanks them before chrono runs.)
- An amount of time is a date only right after `in`. "Call 30m", "Rest 3 days", "Plan the week", "Renew within 3 days" and "Review 3 days from now" keep their words and have no date. (chrono reads them all as that long from now; desktop marks them before chrono runs, so they also keep two date phrases apart. The When field is the exception on desktop: typed text there is nothing but a date, so "3 days" means that.)

### Times of day

- The account's times of day (contract sections 5.6 and 23.1; Morning 09:00, Noon 12:00, Afternoon 15:00 and Evening 18:00 by default, a corpus case's `times`) are time words. A name right after a date is its time ("Gym tomorrow morning" is tomorrow at 09:00; "Lunch friday at noon"), `at <name>` is a time like `at 3pm` ("Call at noon", "at noon tomorrow"), `this <name>` is today at that time even when it has passed, and `tonight` is today at the evening time. A bare or `this` weekday that is today moves to next week when the time has passed ("Tuesday morning standup" at 10:00 on a Tuesday).
- A name on its own ("Morning run"), before a date ("Call MORNING tomorrow") or after a phrase that has a time ("Call tomorrow 3pm evening") is a word of the title. A name that is a date word of section 5.1 is never read.
- chrono's own words (`morning`, `afternoon`, `evening`, `night`, `tonight`, `noon`, `midday`, `midnight`) are never read by chrono: desktop marks them and the names before chrono runs and reads the names itself (`findTimeNames`, `timePhrases` in `extract-dates.ts`), so "Read at midnight" has no date and "Lunch tomorrow noon" without a Noon is date-only.
- The times come from `getTimesOfDay` (`src/shared/when-choices.ts`), which `useWhenChoices` and the Quick Entry window's config keep in step with the synced setting.

### Words that are not dates

- **A date phrase is made of whole words**: it starts at the start of the text or after a space, and ends at a space, the end of the text, or one of `. , ! ? ; )`. "Send Monday's report tomorrow" is due tomorrow; "Call Ana (tomorrow)", "Plan Friday/Saturday", "Ship it tomorrow-ish", `Book "friday" table` and "Tomorrow: call Ana" have no date. chrono reads all of them, so desktop drops the chrono results that are not whole words (`isWholeWords` in `extract-dates.ts`).
- **Phrases about the past are not dates** and stay in the title: `yesterday`, `last night`, `last <weekday>`, `past <weekday>`, `<weekday> last week`, `last week|month|year` and `N days ago` ("Review notes from last friday", "Notes from yesterday" and "Sent 2 days ago" have no date). Desktop blanks the past forms chrono reads before chrono runs (`PAST_PHRASE_RE`); Android only needs the weekday ones, as it has no pattern for the others.

### More than one date

- **A weekday directly followed by another date** (only spaces or a comma between them) is part of the title, and the other date is the due date: "Call Ana about Saturday tomorrow at 3pm" is due tomorrow at 15:00 with the title "Call Ana about Saturday"; "Party Saturday oct 17" is due on 2026-10-17 with the title "Party Saturday". A time is not another date ("Call wed 3pm" is Wednesday at 15:00); `in 2 hours` is. A word between them, connectors included, keeps them apart ("Meeting about Friday on Monday" is due on Friday). chrono would merge the weekday into the date after it (its `MergeWeekdayComponentRefiner`), so desktop drops such a weekday in a refiner that runs before chrono's own (`isWeekdayBeforeAnotherDate` in `extract-dates.ts`).
- **A label, project or priority splits a date phrase** in two, and the first part is the due date: "Call tomorrow @home 3pm" is due tomorrow (date-only) with the title "Call 3pm", and "Dentist tomorrow #Health at 3pm" is due tomorrow with the title "Dentist at 3pm". A connector does not reach across one either: "Pay rent by @money friday" is due on Friday with the title "Pay rent by". Desktop shows chrono a mark in place of the taken text, so chrono cannot read across it.
- **There are no ranges.** `to`, `until`, `through`, `till` or a dash (`-`, `–`, `~`) between two dates or times leaves two phrases, and the first is the due date: "Trip friday to sunday" is due on Friday with the title "Trip to sunday"; "Meeting tomorrow 3pm to 5pm" is due tomorrow at 15:00 with the title "Meeting to 5pm". A range written as one word is not a date: "Meeting tomorrow 3-5pm" is due tomorrow (date-only) with the title "Meeting 3-5pm". Desktop shows chrono a mark in place of a range word between spaces, and drops the ranges chrono finds inside one match ("3-5pm", "oct 10-12").
- **Otherwise the first date phrase is the due date** and the others stay in the title: "Book Friday dinner tomorrow" is due on Friday with the title "Book dinner tomorrow".

### Connectors

The words `on`, `by` and `due` directly before a date phrase, and `at` directly before a time, are removed together with the date: "Submit report by friday" gives the title "Submit report", "Taxes due tomorrow" gives "Taxes", "Call at 9am" gives "Call". A connector with no date after it stays in the title. `from` is not a connector: chrono takes it with a time ("from 3pm"), and desktop leaves it in the title.

### Times

- A time (`3pm`, `3:30pm`, `14:00`, optionally after `at`) can come before or after a date phrase.
- A time without a date is today if it is still ahead, otherwise tomorrow.
- `now` is never a date ("Do it now" keeps its title and has no due date).

### Length

`for` and a length (`for 30m`, `for 90 min`, `for 2 hours`, `for 1h30m`) make a time block when the
text also has a time of day. Contract section 5.4 has the rules; the corpus pins them. Unlike a
label, project or priority, a length does not split a date phrase: "Call tomorrow for 1h at 9am" is
tomorrow at 09:00. chrono reads `for 30m` as 30 minutes from now and `for 3 months` as a date, so
desktop blanks these words before chrono runs.

### Pro phrases

Only with `config.pro` (contract section 5.5; the corpus cases marked `"pro": true`, parsed with the
corpus `people`). A person's name and a colon at the very start (`Jan: send the plan`, `for Priya:
review`) names a known person by contract section 21.5; an unknown or ambiguous name stays. In both
syntax modes `$` names a person anywhere (`$Lalith`, `$"Jan de Vries"`, `for $Priya` for your promise
to them; a `:` right after the name goes with it): a known person by 21.5, an ambiguous name stays,
and any other name is a new person (`{ id: null, name }`) that the app makes when the task is saved.
`$50` is not a person. Only the first `$` phrase is read, and none after a `Jan:` prefix. `starts`
and a date phrase is a start date; a block made by `for 30m` wins over it. `~10m`, `~1h30` are
estimates; `!flag` flags; `req:` at the start marks a request. With Pro off all of these stay in the
title, exactly as before.

### Slash dates

`10/15` follows the device locale's order: month/day for `en-US` (and any locale whose short date puts the month first), day/month for `en-GB` and most others. When the first number cannot be a month (`15/10` in `en-US`) the order flips. ISO dates (`2026-10-15`) are unambiguous. The locale is `ParserConfig.locale`, which defaults to the system locale (`navigator.language` on desktop). Dates without a year that already passed this year roll to next year (`jan 15` in October is next January); a date equal to today stays today.

### The `!` today shortcut

One rule in every entry point (new-task composer, task title editor, Quick Entry), implemented once as `extractBangToday` on desktop and applied by `parse()` whether the parser is enabled or not (only when `bangToday` is on):

- a standalone `!`, a leading `!` ("! call dentist", "!call dentist") or a trailing `!` ("call dentist !", "call dentist!") means today, date-only, and is removed from the title;
- a leading `!` followed by a priority token (`!1`-`!4`, `!low`, `!medium`, `!high`, `!urgent`) is that priority, not a date;
- a `!` inside the text ("Hello! world") is not a date and stays;
- when the parser found another date, the `!` is not used as a date.

### Stored due time (docs/cross-app-semantics-v1.md, section 1)

- A date without a time of day ("tomorrow", "jan 15", "in 3 days", "next week", the `!` shortcut) is stored as that
  local date at **23:59:59** (date-only), never midnight.
- A date with a time ("tomorrow at 3pm", "next friday 14:00", "in 2 hours") keeps the parsed time, to the minute. Desktop
  decides with `dueHasTime` (chrono's `start.isCertain('hour')`); the caller builds the stored value with
  `parsedDue(dueDate, dueHasTime)` (`src/shared/due-dates.ts`), which never mutates the parse result.

---

## Recurrence — identical in both modes

Contract: `docs/cross-app-semantics-v1.md` section 5.2.

| Input | interval | unit |
|-------|----------|------|
| `every day` or `daily` | 1 | day |
| `every week` or `weekly` | 1 | week |
| `every month` or `monthly` | 1 | month |
| `every year` or `yearly` or `annually` | 1 | year |
| `every 2 weeks` | 2 | week |
| `biweekly` or `fortnightly` | 2 | week |
| `every 3 days` | 3 | day |
| `every N {unit}` | N | unit |
| `every <weekday>` (full or short name) | 1 | week |
| `every weekday`, `every mon and thu`, `every first monday`, `every last working day`, `every 2 months on the 15th` and the other set days of contract section 5.2 | `pattern.every` | week or month, with `pattern` (section 27) |

- **Set days** consume the whole phrase as the recurrence token. Without another date the due date is the pattern's first day, today included; a time or a named time in the text applies to it and is the only date token.
- **Shorthand** (`daily`, `weekly`, `monthly`, `yearly`, `annually`, `biweekly`, `fortnightly`) counts when it is the whole remaining input or its **last word**, after labels, projects and priority were removed: "Water plants daily" and "Water plants daily @home" are recurring; "weekly standup" and "Daily review tomorrow" are not (other words follow, so it describes them).
- **`every <weekday>`** (full or short name) is weekly, and the due date is the next occurrence of that weekday (today included) unless the input has another date ("every friday starting oct 20" keeps oct 20). A time after the weekday applies ("every monday 10am" is Monday 10:00); a time on its own is not another date. Desktop leaves the weekday to the date extractor: the recurrence token covers `every` (or `every <weekday>` when another date is used).

### Recurrence → Vikunja API mapping
```typescript
function recurrenceToSeconds(r: { interval: number; unit: string }): number {
  const multipliers = { day: 86400, week: 604800, month: 2592000, year: 31536000 }
  return r.interval * multipliers[r.unit]
}
// repeat_mode = 0 (repeat after duration)
```

---

## Mapping ParseResult → Vikunja API

```typescript
// POST /api/v2/projects/{projectID}/tasks
interface VikunjaTaskPayload {
  title: string                    // ← parseResult.title
  due_date: string | null          // ← parsedDue(parseResult.dueDate, parseResult.dueHasTime) (date-only = local 23:59:59)
  priority: number                 // ← parseResult.priority ?? 0 (0 = unset)
  repeat_after: number             // ← recurrenceToSeconds(parseResult.recurrence)
  repeat_mode: 0 | 1 | 3          // ← 0 for standard repeat_after
  // Labels: read-only on create — use PUT /tasks/{taskID}/labels separately
  // Project: determined by projectID in the URL path
}
```

---

## Edge Cases

### Todoist mode
```typescript
"buy groceries"
→ { title: "buy groceries", dueDate: null, priority: null, labels: [], project: null }

"buy groceries tomorrow 3pm #shopping @errands p3"
→ { title: "buy groceries", dueDate: <tomorrow 15:00>, priority: 2, labels: ["errands"], project: "shopping" }

"review PR #142"
→ { title: "review PR #142", project: null }
// #142 NOT a project — # must be followed by a letter

"call dentist !"
→ { title: "call dentist", dueDate: <today> }

"weekly standup every monday 10am @work"
→ { title: "weekly standup", dueDate: <next monday 10:00>, labels: ["work"], recurrence: { interval: 1, unit: 'week' } }

"Submit report by fri"
→ { title: "Submit report", dueDate: <next friday, date-only> }
// "by" is a connector, so it goes with the date; "fri" counts because "by" precedes it

"Buy sun cream"
→ { title: "Buy sun cream", dueDate: null }
// "sun" is a short name with no connector and no time, and it is not the last word

"Call Ana about Saturday tomorrow at 3pm @call p2 #Personal"
→ { title: "Call Ana about Saturday", dueDate: <tomorrow 15:00>, priority: 3, labels: ["call"], project: "Personal" }
// "Saturday" is directly followed by another date, so it stays in the title

"Plan the weekend"
→ { title: "Plan the weekend", dueDate: null }
// "weekend" is not a date

"Call tomorrow @home 3pm"
→ { title: "Call 3pm", dueDate: <tomorrow, date-only>, labels: ["home"] }
// the label splits the phrase, and the first part is the date

"Trip friday to sunday"
→ { title: "Trip to sunday", dueDate: <friday, date-only> }
// no ranges: the first date is the due date

"Review notes from last friday"
→ { title: "Review notes from last friday", dueDate: null }
// a phrase about the past is not a date

"Water plants daily"
→ { title: "Water plants", recurrence: { interval: 1, unit: 'day' } }

"p3 talk about p2p networking"
→ { title: "talk about p2p networking", priority: 2 }
// \bp2\b won't match "p2p"
```

### Vikunja mode
```typescript
"buy groceries tomorrow 3pm +shopping *errands !3"
→ { title: "buy groceries", dueDate: <tomorrow 15:00>, priority: 3, labels: ["errands"], project: "shopping" }

"review PR #142"
→ { title: "review PR #142", project: null }
// # is not a prefix in Vikunja mode

"email @john about the report"
→ { title: "email @john about the report", labels: [] }
// @ is not a label prefix in Vikunja mode

"task !4 *urgent +inbox"
→ { title: "task", priority: 4, labels: ["urgent"], project: "inbox" }

"Call Ana about the weekend tomorrow at 3pm *call !3"
→ { title: "Call Ana about the weekend", dueDate: <tomorrow 15:00>, priority: 3, labels: ["call"] }

"call dentist !"
→ { title: "call dentist", dueDate: <today> }
// ! alone = today in both modes
```

### Parser disabled
```typescript
"buy groceries tomorrow 3pm #shopping @errands p3"
→ { title: "buy groceries tomorrow 3pm #shopping @errands p3", dueDate: null, priority: null, labels: [], project: null }
// No extraction at all

"call dentist !"
→ { title: "call dentist", dueDate: <today> }
// ! today shortcut STILL works when parser is disabled
```

---

## Syntax Hints (shown when input is empty)

**Todoist mode:**
```
# project   @ label   p1-p4 priority   ! today
```

**Vikunja mode:**
```
+ project   * label   !1-!4 priority   ! today
```

---

## Autocomplete Triggers by Mode

| Mode | Project dropdown triggers on | Label dropdown triggers on |
|------|------------------------------|---------------------------|
| Todoist | typing `#` | typing `@` |
| Vikunja | typing `+` | typing `*` |

With Pro's promises on, typing `$` opens the people in both modes.

---

## Settings Integration

### AppConfig additions (both apps)

```typescript
interface AppConfig {
  // ... existing fields ...
  
  nlp_enabled?: boolean                       // Default: true
  nlp_syntax_mode?: 'todoist' | 'vikunja'     // Default: 'todoist'
}
```

### Config → Parser bridge

```typescript
function getParserConfig(appConfig: AppConfig): ParserConfig {
  return {
    enabled: appConfig.nlp_enabled ?? true,
    syntaxMode: appConfig.nlp_syntax_mode ?? 'todoist'
  }
}
```

### Settings UI requirements

Both apps must have a settings section with:

1. **"Natural Language Parsing" toggle** — maps to `nlp_enabled`
   - Label: "Parse labels, projects, priority, and recurrence from task text"
   - Sublabel: "When off, Quick Entry is a plain text input (the ! today shortcut still works)"

2. **"Syntax Style" selector** — only visible when NLP is enabled — maps to `nlp_syntax_mode`
   - Option A: **Todoist** — `#project  @label  p1-p4` — "Industry standard (Todoist, TickTick)"
   - Option B: **Vikunja** — `+project  *label  !1-!4` — "Matches Vikunja's Quick Add Magic"
   - Show a live preview of the active syntax with example text

### Project/Label Validation

The parser does NOT validate whether projects/labels exist in Vikunja. That's the autocomplete layer.

Both apps implement fuzzy matching for autocomplete:
- Project prefix typed → dropdown of all projects from `GET /api/v2/projects`
- Label prefix typed → dropdown of all labels from `GET /api/v2/labels`
- Match by substring, case-insensitive
- Cache lists (refresh every 60s or on window focus)
