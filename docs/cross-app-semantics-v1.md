# Cross-app semantics v1

This contract defines how Vicu desktop and Vicu Android interpret synced data, so the same
server state means the same thing on every device. The file is kept identical in both repos
(`docs/cross-app-semantics-v1.md`), next to `description-format-v1.md`.

Test vectors live in `test-fixtures/` in both repos and must stay byte-identical:

| Fixture | Covers |
|---|---|
| `cross-app-semantics-v1.json` | due-date rules, smart lists, weeks, custom-list windows, rules and sorting, saved-filter import, review math, completion hold, date display, collaboration, hidden tasks, synced preferences, task order, project categories, guided organizing, routines on Today, time blocks, Events and calendars, Pro, Work and Personal, When choices, making a task a subtask, standalone lists, label order, repeat patterns |
| `nlp-corpus-v1.json` | quick-add parsing |
| `routine-archive-v1.json` | routine merge, pruning and archive rules |
| `ai-tools-v1.json` | the assistant (see `ai-assistant-v1.md`) and Pro's Copilot prompt (section 21.12) |
| `design-tokens-v1.json` | colour roles, type, radii and motion (see `design-system-v1.md`) |

Both test suites load these files. When behavior changes, change the fixture first, in both
repos, in the same release.

All times in this document are **local wall-clock times in the device's time zone** unless
they say UTC. Fixtures write them as `YYYY-MM-DDTHH:mm:ss` without an offset; tests convert
them with the system time zone. Fixtures avoid DST transition hours.

---

## 1. Due dates

### 1.1 Date-only values

- A due date without a time of day ("date-only") is stored as **local 23:59:59** of that date
  (milliseconds 0), converted to UTC for the API.
- A due date with an explicit time ("3pm", "14:30", a time picker) is stored as typed.
- No due date is Vikunja's null date `0001-01-01T00:00:00Z`. To clear a due date, send
  `"due_date": null` in a merge patch (the server stores the null date).

### 1.2 Display

- A due date whose local time is 23:59:59 is date-only: show the date, no time.
- Legacy values at local 00:00:00 are also shown as date-only (older versions stored
  date-only values at midnight). Don't rewrite them in bulk; they become 23:59:59 the next
  time the user sets the date.
- Any other local time is explicit: show the time (device 12/24-hour setting).
- Show the year when the date is not in the current year. How dates are phrased in each
  place (rows, chips, headers, the logbook) is section 8.

### 1.3 Setters

Every place that sets a date-only due date uses one helper per app (desktop
`dateOnlyDue(localDate)`, Android `DueDates`). Reference: Tue 2026-10-06 10:00.

| Action | Result |
|---|---|
| Today | 2026-10-06 23:59:59 |
| Tomorrow | 2026-10-07 23:59:59 |
| Next week | Monday of next week, 2026-10-12 23:59:59 (on a Sunday: the next day). With another week start, the Monday in next week (section 2.1) |
| Pick a date (calendar) | that local date at 23:59:59, built from the local calendar date, never from UTC millis |
| "!" shortcut | today, 23:59:59 |
| Postpone / move by N days | adds N calendar days and keeps the time of day; a legacy 00:00 value becomes 23:59:59. The When pickers' Move by counts an overdue task from today (section 22.3) |

Reminders relative to the due date ("1 hour before") are computed from the stored value, so
"1 hour before" a date-only task fires at 22:59:59 that day.

---

## 2. Days, weeks and smart lists

- "Today" is the device's local calendar date. A task is due today when the local date of its
  due date equals today, whatever the time of day.
- Weeks start on **Monday** and end on **Sunday**, unless the account chose another week start
  (section 2.1).
- **Today list**: open tasks with a due date whose local date is today or earlier, and open tasks
  with a time block that starts today (section 16), whatever their due date.
  - Overdue section: a due date whose local date is before today.
  - Today section: every other task on the list. A task due at 08:00 today is still in the Today
    section at 10:00; it moves to Overdue tomorrow.
- **Upcoming list**: open tasks whose local due date is tomorrow or later. A task due Friday with a
  block today is on both lists.
- Server filters must use local-day boundaries converted to UTC, for example "before the start
  of tomorrow" is `due_date < '<local tomorrow 00:00 as UTC ISO>'`. A server filter may return
  more than the window (the client filters exactly), never less. The Today list's filter is
  `done = false && ((due_date != '<null date>' && due_date < '<local tomorrow>') || (start_date >= '<local today>' && start_date < '<local tomorrow>'))`.
- Every count of the Today list (badges, widgets) uses the same rule.

### 2.1 Week start

- The synced preference `week_start` (section 11.3) is the day a week starts on: `"monday"` (the
  default, written as `null`), `"sunday"` or `"saturday"`. Any other value acts as the default and
  is kept. A week is that day and the six days after it. It is the same on every device of the
  account and never follows the device's region.
- It decides:
  - the first column of every month calendar and the order of the weekday buttons in an editor;
  - the `this_week` window (sections 3.1 and 17) and `/w` in a rule (section 3.5);
  - which week "next week" is: the Next week setter (section 1.3) and the quick-add phrases
    `next week`, `next <weekday>` and `<weekday> next week` (section 5);
  - the weeks of a routine's trend (section 6.11) and of the planner's week view;
  - `week_starts` in what the assistant is told (`docs/ai-assistant-v1.md`).
- **Next week as a date** is the Monday in next week: the first Monday on or after the first day
  of the week after today's. With `monday` that is the rule of section 1.3 unchanged. With
  `sunday`, on Wed 2026-11-18 it is Mon 2026-11-23, and on Sun 2026-11-22, whose week has just
  started, Mon 2026-11-30.
- **It never changes a schedule.** "Every 2 weeks" in a routine (section 6.5) and in an Event
  (section 20.4), and the `WKST` of an imported calendar file (section 20.10), count their weeks
  as before, whatever the setting: a shared routine falls on the same days for everyone, and
  nothing moves when the setting changes. Workdays are Monday to Friday. Text that counts days
  ("3 weeks ago", the weekly review's 7 days) does not read it.
- **Vikunja's own setting** (`settings.week_start` of `GET user`: 0 Sunday, 1 Monday, up to 6
  Saturday) is never written and never followed by itself: an account that never set it reads 0.
  An app may read it to offer it. While it names one of the three days and differs from the week
  start in use, the setting shows "Vikunja is set to Sunday." with "Use Sunday", which writes the
  preference. Nothing changes until the person chooses.
- Vectors: the `weekStart` block of the fixture (reading the value, the offer, the month grid,
  the order of weekdays), and every vector of `weeks`, `dueDates.setters`, `customLists`,
  `searchFilters` and `customListRule`, every corpus case and every `trend` case that has a
  `weekStart`. A vector without one runs with Monday.

---

## 3. Custom lists

Custom lists sync through the `vicu-custom-lists:v1` carrier. The list `filter` object gains
these fields:

| Field | Type | Meaning |
|---|---|---|
| `include_overdue` | boolean, optional | Whether date windows also include overdue tasks. Absent means `true`. |
| `assigned` | string, optional | `me`, `others` or `nobody` (section 3.3). Absent means no condition. |
| `comments` | string, optional | `unread` or `any` (section 3.3). Absent means no condition. |
| `shared_only` | boolean, optional | Only tasks of shared projects (section 3.3). Absent means `false`. |
| `changed_within_days` | whole number, optional | Only tasks changed on the last N local days, today included (section 3.3). Absent means no condition. |
| `reminder` | string, optional | `any` or `none` (section 3.2). Absent means no condition. |
| `rule` | string, optional | A condition in Vikunja's filter language (section 3.5). Absent or empty means no rule. |
| `rule_include_nulls` | boolean, optional | Whether a condition of the rule also matches a task without a value for its field (section 3.5). Absent means `false`. |
| `then_by` | array, optional | Further sort keys after `sort_by` and `order_by`, each `{ "sort_by", "order_by" }` (section 3.6). Absent means none. |
| `include_subprojects` | boolean, optional | Whether `project_ids` also matches active descendant subprojects of the listed projects (section 3.2). Absent means `false`. |
| `category_ids` | array of strings, optional | Project category ids to include or exclude (section 3.2). Absent or empty means no condition. |
| `category_filter_mode` | string, optional | `include` (default) or `exclude` for `category_ids` (section 3.2). Absent or another value means `include`. |
| `exclude_subtasks` | boolean, optional | Whether subtasks (tasks with a `parenttask` relation) are excluded (section 3.2). Absent means `false`. |

The list value (next to `id`, `name`, `icon` and `filter`) gains `color`, a 6-digit hex colour
(`#rrggbb`, lowercase); `saved_filter_id`, a whole
number, when the list was imported from a Vikunja saved filter (section 3.7); `project_view`, an
object `{ "project_id", "view_id" }` of whole numbers, when it was imported from a project view
(section 3.9); and `import_base`, an object, what the import took from Vikunja (section 3.7). The
custom-list document gains `imported_saved_filters` at its top level: the ids of every saved filter
any device imported, as an array of whole numbers (section 3.7).

Apps write `color`, `assigned`, `comments`, `shared_only`, `changed_within_days`, `reminder`, `rule`,
`rule_include_nulls`, `then_by`, `include_subprojects`, `category_ids`, `category_filter_mode` (only
when `exclude` with a non-empty `category_ids`), `exclude_subtasks`, `saved_filter_id`, `project_view`
and `import_base` only when they are set. A string value of `assigned`, `comments` or `reminder` that
this version does not know is kept as it is and is no condition, like a `due_date_filter` from a
newer app.

Both apps' protocol normalizers must **preserve unknown fields** in list values and filters
from now on, so a future field added by one app survives a round trip through the other.

A list's `icon` is a key of the shared icon set (`folder`, `star`, ... `palette`; empty or a key
an app does not know is drawn as the filter icon), or `none`: the list is drawn without an icon,
and its name starts where the icon would be (a name may begin with an emoji instead). Places that
need an icon whatever the list says (a bottom-bar slot, which has its own) are not affected.

A list's `color` tints its icon wherever the list is drawn (sidebar, drawer, Settings), just like
a project's `hex_color`. Input with or without a leading `#` and in any case normalizes to
lowercase `#rrggbb`; empty or invalid values are omitted (default icon colour). Places that pick
their own colour (such as a bottom-bar slot) are not affected.

### 3.1 Date windows (`due_date_filter`)

With today = T (local date):

| Value | Tasks included (open tasks, or all when `include_done`) |
|---|---|
| `all` | no date condition |
| `overdue` | local due date < T |
| `today` | local due date = T |
| `this_week` | T ≤ local due date ≤ the last day of T's week: Sunday (on a Sunday: T only), or the day before the week start of section 2.1 |
| `this_month` | T ≤ local due date ≤ last day of T's month |
| `has_due_date` | any due date |
| `no_due_date` | null date (or empty) |

For `today`, `this_week` and `this_month`: when `include_overdue` is true (or absent), tasks
with a local due date before T are included too. `overdue`, `has_due_date`, `no_due_date` and
`all` ignore the flag.

The server keeps "no date" as SQL NULL, and no filter comparison is true for NULL (not even
`due_date = '0001-01-01T00:00:00Z'`; checked against Vikunja 2.4.0). So `no_due_date` adds no
server clause and the device keeps the tasks without a date; `has_due_date` may send
`due_date != '0001-01-01T00:00:00Z'`, which drops them.

### 3.2 Other conditions

- `include_done: false` keeps open tasks only.
- `exclude_subtasks: true` excludes any task that has a `parenttask` relation (a subtask, whether
  or not its parent matches the list, is open or is done). Adds no server clause; evaluated on the
  device.
- `project_ids` with `project_filter_mode` `include` (default) keeps tasks in those projects;
  `exclude` removes them. When `include_subprojects` is `true`, each project in `project_ids` also
  matches every active (non-archived) descendant reachable by walking `parent_project_id` through
  active projects (cycle-safe) — so `include` includes their tasks and `exclude` excludes them.
  Because the server does not know subproject ancestry, `include_subprojects: true` omits the
  server `project_id` clause and filters on the device.
- `category_ids` with `category_filter_mode` `include` (default) keeps tasks whose project belongs
  to one of those project categories (section 13); `exclude` removes them. A project's category is
  resolved from its top-level listed ancestor (section 13.2: non-archived, not the Inbox, walking
  `parent_project_id` through listed projects, cycle-safe), so subprojects inherit their top-level
  project's category and the Inbox, archived projects, cycles and uncategorized projects have none.
  Vikunja knows nothing of categories, so this condition adds no server clause and filters on the
  device. When both `project_ids` and `category_ids` are non-empty, both must pass.
- `include_today_all_projects` (when `project_ids` or `category_ids` is non-empty): a task passes
  the project and category conditions if it passes the rules above **or** it falls in the `today`
  window (which honors `include_overdue`). This works the same in include and exclude mode. The date
  window, `exclude_subtasks` and all other conditions still apply to every task.
- Vectors for `exclude_subtasks`, `include_subprojects`, `category_ids` and `category_filter_mode`:
  the `customListScope` block of the fixture.
- `priority_filter` keeps tasks whose priority is in the list.
- `label_ids` keeps tasks with at least one of the labels.
- `reminder: any` keeps tasks with a reminder: at least one entry in the task's `reminders` (a
  date and time, or one relative to the due, start or end date, whether or not that date is set),
  or a location reminder this device knows (section 11.7: the synced `location_reminder.<taskId>`
  entry, and on a phone a reminder at a spot kept only on that phone). These are the tasks whose
  rows show the bell. `reminder: none` keeps tasks with neither. Another string is no condition.
  The server cannot see location reminders, so the condition adds no server clause and is
  applied on the device only. Vectors: the `customListReminders` block of the fixture (its tasks
  with `reminders` in Vikunja's shape, and `located`, the ids of the tasks with a location
  reminder; a vector's own `located` replaces the block's).
- `blocked: hide` removes the blocked tasks (section 3.10) and `blocked: only` keeps only them;
  absent, `show` or another string is no condition. A done task is never blocked, so `only` keeps
  no done task. Vikunja cannot filter on it, so it adds no server clause. Vectors: the
  `blockedTasks.conditions` block of the fixture.
- Evaluate all conditions on the full task set **before** hiding nested subtasks. A subtask
  that matches is shown even when its parent doesn't. The same applies to Tag views.

### 3.3 Collaboration and activity

These conditions gather the tasks people share (section 9) and the tasks that moved. Next to
today, the evaluator takes who you are and which projects are shared.

- A project is **shared** as in section 9.1: its members include someone besides you; one whose
  members are not known yet is not shared. `assigned` and `comments: unread` only match tasks of
  shared projects, the tasks whose rows show assignees and the unread mark; a task of a project
  nobody else can see never matches them, whatever the server holds for it. `comments: any` matches
  a task of any project, as comments are on every task (section 9.1).
- `shared_only: true` keeps tasks of shared projects.
- `assigned`: `me` keeps tasks you are assigned to (alone or with others); `others` keeps tasks
  with at least one assignee where you are not one of them; `nobody` keeps tasks without
  assignees. While you are not known (signed out), `me` and `others` match nothing.
- `comments`: `unread` keeps tasks whose `is_unread` is true (a comment or a mention you have not
  read, section 9.4); `any` keeps tasks with a `comment_count` above 0. A task you read in an
  `unread` list keeps its place there until you leave the list, so opening the thread does not
  pull the row away; the next visit no longer shows it.
- `changed_within_days: N` (a whole number, 1 or more) keeps tasks whose `updated` is at or
  after the start of the local day N - 1 days before today: 1 is changed today, 7 the last seven
  days (a time after now, from a server clock ahead of this device, counts too). The server moves `updated` when a task is edited, completed or reopened, when a comment is added, edited or deleted,
  when it is assigned or unassigned, or labelled; marking its comments read does not (checked on 2.4.0). It
  counts your own changes too: the API does not say who changed a task. Any other value (0, a
  negative or a fraction, not a number) is no condition. The server clause
  `updated >= '<start of that local day>'` is exact.
- `include_today_all_projects` only widens the project condition; these conditions still apply
  to every task.
- Apps read `comment_count` and `is_unread` with the task lists they already fetch (section 9.4),
  so these conditions cost no extra requests.

Vectors: the `customListActivity` block of the fixture (`me`, the shared project ids, its own
tasks with `assignees`, `commentCount`, `unread` and `updated` as local wall-clock times; a
vector with `signedOut: true` runs without `me`).

### 3.4 Edge references

| Today | `this_week` ends | `this_month` ends |
|---|---|---|
| Tue 2026-10-06 | Sun 2026-10-11 | 2026-10-31 |
| Sun 2026-10-11 | Sun 2026-10-11 | 2026-10-31 |
| Mon 2026-10-12 | Sun 2026-10-18 | 2026-10-31 |
| Sat 2026-10-31 | Sun 2026-11-01 | 2026-10-31 |

### 3.5 The rule

A list's `rule` is written in the filter language of Vikunja's saved filters, as Vikunja 2.8
reads it, so an imported filter means the same thing in Vicu. A task is on the list when it passes
the conditions of sections 3.1 to 3.3 **and** the rule. Like those conditions, the rule is checked
on the full task set before nested subtasks are hidden.

**Grammar.**

- A rule is a sequence of terms joined by `&&` or `||`. A term is `field operator value`, or a
  group `( ... )` holding its own sequence.
- Joins apply **left to right without precedence**, as on the server: `a || b && c` means
  `(a || b) && c`, and `a && b || c` means `(a && b) || c`.
- Operators: `=`, `!=`, `>`, `>=`, `<`, `<=`, `like`, `in` and `not in`. The words are lowercase
  and have whitespace on both sides.
- A value is quoted with `'` or `"` (a backslash escapes the next character), or it runs up to the
  next `&`, `|`, `(` or `)` and is trimmed. A value holding one of those characters must be quoted.
  `in` and `not in` take a comma-separated list; each item is trimmed.
- Field names are lowercase. Whitespace between tokens is free.
- A rule longer than 16,384 bytes, nested deeper than 100 groups, or adding more than 10,000
  business days in total is invalid.

**Fields.**

| Field | Kind | Value |
|---|---|---|
| `done` | yes or no | `true` or `false` (also `1`, `0`, `t`, `f`, in any case) |
| `priority`, `id`, `index`, `repeat_after`, `project` (also `project_id`), `created_by_id` | whole number | digits, optionally signed; `repeat_after` is in seconds |
| `percent_done` | number | a decimal, 0 to 1 |
| `due_date`, `start_date`, `end_date`, `done_at`, `created`, `updated` | date | see Dates |
| `title`, `description`, `hex_color` | text | any text; `hex_color` without `#` |
| `labels` | many label ids | label ids |
| `assignees` | many usernames | usernames |
| `reminders` | many dates | see Dates; each reminder's moment (a relative reminder's computed moment) |
| `created_by` | username | a username |

Any other field makes the rule invalid. `bucket_id`, `position` and `uid` are valid on the
server but not here (section 3.7 drops them on import).

**Comparing.**

- Single-valued fields compare the task's value with the operator. `in` matches when the value
  equals any item, `not in` when it equals none. Text compares exactly, case included, and the
  range operators compare text by its characters. `like` means the text contains the value,
  ignoring case; it is only allowed on text fields, `assignees` and `created_by`.
- A date field without a value (no due date, an open task's `done_at`, ...) fails every comparison,
  `!=` and `not in` included. Whole numbers, numbers, text and `done` always have a value
  (a priority of 0 is the value 0).
- Many-valued fields (`labels`, `assignees`, `reminders`): `=`, `in` and the range operators match
  when at least one value matches; `!=` and `not in` match when no value equals the item or items
  (so a task without labels passes `labels != 4`). `labels = 4 && labels = 5` needs both labels.
- Consecutive terms joined by `&&` on the same many-valued field that all use range operators
  (`>`, `>=`, `<`, `<=`) must hold for **one** value together: `reminders > A && reminders < B`
  asks for a reminder between A and B.
- `created_by` compares the creator's username, with `=`, `!=`, `in` and `not in` only.
- `assignees like ...` and `created_by like ...` are skipped, as the server skips them: the term
  is removed together with the join in front of it.
- `labels` and `project` take ids. Editors show names and save ids.

**Dates.** A date value is either

- a fixed date: `YYYY-MM-DD`, `YYYY-MM-DD HH:mm`, or an RFC 3339 date-time. Without an offset it
  is a local wall-clock time (midnight for a bare date); with one, that instant; or
- date math: an anchor, `now` or a fixed date followed by `||` (`2026-10-06||`), then any number
  of steps. A step is `+N<unit>` or `-N<unit>` (N whole, 1 when left out) or `/<unit>`, which
  rounds down to the start of that unit. Units: `y` year, `M` month, `w` week, `d` day, `h` or
  `H` hour, `m` minute, `s` second, and `b` business day (Monday to Friday, only after `+` or
  `-`: each step moves one day and skips Saturdays and Sundays). Weeks start on Monday, or on the
  week start of section 2.1. A value with `||` must be quoted.

`now` and local wall-clock times are read in the **device's time zone**, so `now/d` is the start
of the local day. (The server reads them in the filter's time zone; section 2 rules here.)

**Without a value.** When `rule_include_nulls` is true, every term of the rule also matches a
task that has no value for its field: a date without a value, a whole number of 0, no labels, no
assignees or no reminders. Text, `percent_done`, `done` and `created_by` always have a value.

**An invalid rule** (one that does not read, or names a field, operator or value this section does
not allow) matches **no task**, and the editor says what is wrong. An absent or empty rule is no
condition.

**The server.** When a list asks the server for tasks, apps send `(<the usual superset>) &&
(<rule>)` as `filter`, with `filter_timezone` set to the device's zone and `filter_include_nulls`
set from `rule_include_nulls`, unless the rule uses `like`: the server's case rules depend on its
database, so such a rule is left to the device. So is a rule that rounds to a week (`/w`) while
the week start is not Monday: the server has its own week. The device's check stays the exact one.

Vectors: the `customListRule` block of the fixture. `tasks` use local wall-clock times; each
vector gives `now`, the `rule`, `includeNulls` and the ids that match, in task order. `invalid`
lists rules that must be rejected.

### 3.6 Sorting by more than one key

A list sorts by `sort_by` and `order_by`, then by each `then_by` entry in turn. Tasks that tie on
every key are ordered by project and then by the project's order (section 12.7; the desktop's Quick
View leaves them in the order they came in). Sort keys: `due_date`, `start_date`, `end_date`,
`done_at`, `created`, `updated` (dates: a task without the date comes last whichever the order),
`priority`, `percent_done`, `done` (open before done when ascending), `id`, `title` (ignoring case),
`position` (within each project, section 12.7) and `reminder`. A `then_by` entry with a key this version does not know is skipped; a `sort_by` it
does not know keeps the fallback (most recently updated first). `order_by` is `asc` or `desc`, and
anything else is `asc`.

`reminder` sorts by the task's earliest reminder. A reminder relative to a date is that date plus
`relative_period` seconds, worked out on the device (the `reminder` the server stores next to it
goes stale when the date moves, so it is not read), and has no time while that date is not set; any
other reminder is its `reminder`. Like the dates, a task without a reminder time comes last
whichever the order; a location reminder (section 11.7) has no time. It is sorted on the device
only, as the server cannot sort by it.

Vectors: `customListSort` gives tasks (`reminders` in Vikunja's shape), a filter's `sort_by`,
`order_by` and `then_by`, and the order of ids.

The editors name `position` **Project order**, with the line "Projects by name, then each project's
own order" (it was "Position", which did not say that it orders by project first).

**Blockers first.** `blockers_first: true` moves each open blocker (section 3.10) that is a row of
the list to just above the first row it blocks, after every sort key and the project order.
Absent or `false` is off, and a version that does not know it sorts as before. It is written only
when true.

- The rows are taken in the list's sorted order. Before a row is placed, its blockers that are rows
  of the list and not placed yet are placed, in the list's order, each with its own blockers first;
  then the row. A chain keeps its order and a blocker that blocks two rows goes above the first.
- Relations that form a loop among the list's rows (section 21.2: an edge inside a strongly
  connected component of the blocked-by graph, or a task blocked by itself) are left out, so the
  rows of a loop keep the list's order.
- Only rows move. A subtask drawn under its parent row is not a row; a blocker the list does not
  show, or a done one, changes nothing.
- A row placed before its own turn is **moved**: it is not offered a drag or a Move up or Move
  down step (section 12.7), because the list puts it back above the row it blocks.

Vectors: `blockedTasks.order` gives the rows in the list's sorted order, the order with Blockers
first and the moved rows.

### 3.7 Saved filters

Vikunja returns each saved filter in `GET projects` as a pseudo-project with a **negative id**:
saved filter `n` is project `-(n + 1)`, and `-1` is Vikunja's Favorites. Apps never show, store or
act on a project with an id below 0 as a project. They read saved filter `n` with
`GET filters/{n}`.

**Importing.** A saved filter becomes a custom list:

- `name` is the filter's title, and the icon is `filter_list`.
- `filter` has the defaults of every form condition except `include_done`, which is `true` (the
  rule decides). `rule` is the filter's `filters.filter` with the terms below removed, and
  `rule_include_nulls` is `filters.filter_include_nulls`. A filter with no `filter` text but a
  search text `s` gets the rule `title like <s> || description like <s>`, written out as below.
- `bucket_id`, `position` and `uid` terms are removed with the join in front of them (or the join
  behind them, for the first term of a sequence); a group left empty is removed the same way. The
  rule is then written out again: terms as `field operator value` with single spaces, list items
  joined by `, `, joins as ` && ` and ` || `, groups in parentheses, and a value quoted with `'`
  (a backslash before `'` and `\`) when it is empty, holds `&`, `|`, `(`, `)`, `'`, `"` or `\`,
  holds a comma (outside a list), or starts or ends with a space. A rule with nothing removed is
  kept exactly as it came.
- Sorting: each `sort_by[i]` with `order_by[i]` (default `asc`), in order. The first key this
  version sorts by (section 3.6) becomes `sort_by` and `order_by`, the rest `then_by`. `position`
  and keys it cannot sort by are left out. Without any, the list sorts by `due_date` ascending.
- `saved_filter_id` is `n`.
- The result is **exact** when nothing was left out; **changed** with the reasons, in this order,
  `kanban_column` (a `bucket_id` term was removed), `other_field` (a `position` or `uid` term was
  removed), `manual_order` (`position` was in the sort) and `sort_key` (another sort key was left
  out); or **unreadable** when the rule is still invalid by section 3.5 after the removal, and it
  is not imported.

**When.** On a device's **first connect** to an account (the first successful sync of that account
on a version with this section; a device keeps that per account), the app imports every saved
filter that is not unreadable and not in the document's `imported_saved_filters`, right after
syncing the custom lists, and adds their ids there. After that, a saved filter not in
`imported_saved_filters` is offered, and the person may import any filter again.

**Duplicates.** `imported_saved_filters` merges as the union of both sides, in ascending order.
When two lists with values hold the same `saved_filter_id`, or the same `project_view.view_id`
(section 3.9), the one whose `id` sorts first (as a string) is the list; apps hide the others and
write a tombstone for each at their next write. An imported list is an ordinary list: changing it
never changes the saved filter, and the saved filter is never changed or deleted.

**The import base.** Every import writes `import_base` on the list it makes, and keeps it up to
date as below (written only when set; a version that does not know it keeps it as an unknown
field, section 10.8). It holds what the import took from Vikunja: `updated`, the source's `updated`
exactly as the server wrote it (empty when the server sent none), and the four **parts** as the
import made them:

| Part | Base keys | Equal when |
|---|---|---|
| `name` | `name` | the strings are equal |
| `rule` | `rule`, absent when none | both are absent, or the strings are equal |
| `include_nulls` | `rule_include_nulls`, written only when true | both are true or both are not |
| `sort` | `sort_by`, `order_by`, `then_by` (only when not empty) | all three are equal; an absent `then_by` equals an empty one |

A list imported by a version without this has no base.

**Importing again.** Importing a source that already has a list never adds a second list. The app
makes a *new import* of the source (the list and base an import would make now) and compares it
with the list, part by part, giving each part a state:

- `same`: the list's value equals the new import's;
- otherwise, with a base: `vicu` when the new import's value equals the base (only the list
  changed), `vikunja` when the list's value equals the base (only the source changed), and `both`
  when neither does;
- otherwise, without a base: `differs`.

The source's **status** is `same` when every part is `same`; else `differs` when a part is
`differs`; else `both` when a part is `both`, or one part is `vikunja` and another is `vicu`; else
`vikunja` when a part is `vikunja`; else `vicu`. The other conditions of a list (projects, labels,
dates, Pro's keys, ...) are not parts and never change a status.

The review sheet shows each source that has a list with its status. `vikunja`, `both` and `differs`
start ticked, `vicu` starts unticked, and `same` cannot be ticked. A ticked source that was imported
before but has no list now (it was deleted) imports a new list as on first import. For each ticked
source that has a list, the app shows the parts that are not `same`, with their state and both
values, and asks:

- **Overwrite**: the four parts take the new import's values and `import_base` becomes the new
  import's. Everything else stays: the list's `id`, `icon`, `color`, place in the order, its other
  conditions, Pro's keys and unknown fields.
- **Skip**: the list stays as it is and `import_base` becomes the new import's, so the same change
  is not offered again. A part that differs then reads `vicu`.

One answer can be given for every remaining source. The answers are written as one change, with
one Undo that puts every list and base back as it was.

**Changed in Vikunja.** `GET projects` moves a saved filter's pseudo-project `updated` with every
change of the filter. After a sync, a device reads each saved filter that has a list with a base
whose `updated` differs from the pseudo-project's, once per new `updated` value, and offers the
filters whose status is `vikunja` or `both` (with the new filters, when there are any). Not now hides
the offer until a filter changes again. A list without a base is never offered this way; the review
sheet still shows it.

Vectors: `savedFilterImport.filters` gives saved filters as `GET filters/{n}` returns them and
the list each becomes (`filter`, `savedFilterId`, `status`, `reasons`, and `importBase` where it is
checked), `savedFilterImport.duplicates` gives lists with `savedFilterId` or `projectViewId` and the
ids kept, `savedFilterImport.compare` gives a list (with or without `importBase`) and a new import,
and the state of each part and the status, and `savedFilterImport.answers` gives a list, a new
import, and the list after Overwrite and after Skip.

### 3.8 Pro conditions

Lists can hold Pro's conditions (section 21). They are written only when set, evaluated by every
version that knows them whether Pro is on or off (decision 23), kept unchanged by versions that do
not (section 10.8), and never sent to the server: the server filter stays a superset.

| Key | Values | Matches |
|---|---|---|
| `availability` | `available`, `remaining`, `all` | `available`: open tasks without a reason of section 21.2; `remaining`: open tasks; `all` (or another value): no condition |
| `flagged` | `true`, `false` | `is_favorite` equals it; another type is no condition |
| `estimate_max` | minutes, a whole number of 1 or more | tasks with an estimate (21.7) of at most that; no estimate does not match |
| `project_status` | `active`, `on_hold`, `any` | the task's project is not on hold, or is (21.2, by status only) |
| `promise` | `theirs`, `mine`, `any` | an open promise of that direction (`any`: either) |
| `person` | label ids | the open promise's person, or one of the task's labels, is one of them |
| `group_by` | `project`, `label`, `person`, `due`, `start`, `flagged`, `none` | how the list groups its rows; another value is `none` |
| `row_fields` | an array of `project`, `labels`, `blocked`, `due`, `start`, `estimate`, `flag`, `notes` | what rows show, in that order; unknown entries are left out. Absent: `project`, `labels`, `blocked`, `due`, `flag`, `notes`. `blocked` is the Blocked mark (design system section 4) |
| `table_columns` | an array of `project`, `blocked`, `due`, `start`, `reminder`, `estimate`, `priority`, `flag` | the columns a task table shows after the title, always in that order; unknown entries are left out. Absent: all but `blocked` and `reminder`. `reminder` is the earliest reminder time (section 3.6); a task with only a location reminder shows its place. `blocked` names the first open blocker (section 3.10) and "+N" for the others, and sorts by how many there are, a task without one last. Only desktop has the table; Android keeps the key |

An editor writes `row_fields` and `table_columns` from the keys it knows, so a version without
`blocked` that changes them leaves it out; ticking it again brings it back.

A device that does not have what a condition reads yet (the ledger, the synced preferences) treats
it as no condition, like a version that does not know it (O5). The list editor shows the Pro section
for a list that has any of these conditions, also on a device with Pro off. Vectors:
`customListPro` (the matches with and without that data, `hasCondition`, `rowFields`, `groupBy`).

### 3.9 Project views

A Vikunja project has views (`GET projects/{id}/views`), each with its own filter and sort. Vicu's
project screen shows a project's open tasks and does not read them; instead the review sheet of
section 3.7 also offers views, which import as custom lists.

**Offered.** A view is offered when its project is a real project (id 1 or more) that is not
archived, its `view_kind` is `list`, `table` or `gantt` (never `kanban`), and it is not one Vikunja
makes by default. The defaults are a `list` view whose `filter.filter` is `done = false` (trimmed)
and a `table` or `gantt` view whose `filter.filter` is empty; in both, `filter.s` is empty, there is
no `sort_by` and `filter_include_nulls` is false. A view whose `filter` is absent or null reads as an
empty one. Views are offered only in the review sheet: never on first connect and never after a
sync.

**Importing.** A view becomes a list as a saved filter does (section 3.7, with the view's `filter`
in place of `filters`, and the same status and reasons), and:

- `name` is the project's title, `: ` and the view's title (both trimmed): `Shopping: All items`;
- `project_ids` is the view's project with `project_filter_mode` `include` (a view shows its own
  project's tasks, not its subprojects'), and `add_to_project_id` is that project;
- `project_view` is `{"project_id": p, "view_id": v}`, in place of `saved_filter_id`;
- the base's `updated` is the view's.

Importing a view again works as in section 3.7. No document records imported views: a view is
imported while a list holds its `project_view.view_id`.

Vectors: `savedFilterImport.views` gives a project, a view as the server returns it, whether it is
offered, and the list it becomes with its status and reasons.

### 3.10 Blocked tasks

A task is **blocked by** the tasks of its Vikunja `related_tasks.blocked` (the server adds the
inverse `blocking` to the other task). It needs no Pro: every version reads it, and the rules here
are the same with Pro on or off.

- **Open blockers.** A blocker is open when the device's own copy of that task is open; without a
  copy, when the relation's `done` is not true (the rule of section 21.2). A done copy, or a
  relation entry with `done: true` and no copy, is not open.
- **Blocked.** An open task with at least one open blocker is blocked; its **count** is the number
  of its open blockers. A done task is never blocked and has no count. A loop is not left out of
  the count: each task of the loop is blocked, which is how the person sees it.
- **The mark.** Every list row of a blocked task shows the Blocked mark with the count (design
  system section 4): smart lists, projects, labels, custom lists and Search. Widgets and the Plan
  screen do not. While Pro's row says After (section 21.2), the row has no mark.
- **Editing.** Both apps add and remove relations of the kinds `blocked`, `blocking`, `related`,
  `duplicateof`, `duplicates`, `precedes` and `follows` from the task's editor. The editor lists a
  task's relations by kind in that order (Blocked by, Blocking, Related, then the others). It
  does not offer a `blocked` relation to a task the task is blocking, nor a `blocking` one to a
  task it is blocked by: they would wait on each other. While Pro's availability layer is on, its
  After field holds the Blocked by tasks, so the list leaves that kind out.
- **The condition** `blocked` (section 3.2) and **Blockers first** (section 3.6) read the same
  rule. Neither is sent to the server.

Vectors: `blockedTasks` gives the device's copies of the tasks (`blocked`: the relation entries,
with `done` as the server sends it), `counts` (the count of each task, 0 when not blocked),
`conditions` and `order`.

---

## 4. Project review

The review footer format is unchanged. Status math uses **local calendar dates** only:

- `today` = the device's local date.
- `last` = `lastReviewedAt` (a local `YYYY-MM-DD`).
- `cadence` = `cadenceDaysOverride` or the global default (14).
- `next = last + cadence days`, `daysSince = today - last`, `daysUntil = next - today`.
- Overdue when `daysUntil < 0`; "due today" when `daysUntil = 0`.
- `never` (or no `lastReviewedAt`): overdue, no dates. `excluded`: never overdue, no dates.

---

## 5. Quick-add parsing (NLP)

Both apps must produce the results in `nlp-corpus-v1.json`. The syntax (labels, projects,
priority, modes, the disabled parser) is defined in `shared-parser-spec.md`; this section adds
the date and recurrence rules.

### 5.1 Dates

- Date-only phrases produce local 23:59:59 (section 1.1). Phrases with a time keep the time.
- Supported date phrases: `today`, `tomorrow`, weekday names, `this <weekday>`,
  `next <weekday>`, `<weekday> this week`, `<weekday> next week`, `next week`, `next month`,
  `in N days|weeks`, `in N hours|minutes` (exact time), month-name dates (`jan 15`, `15 jan`,
  `march 3rd`), ISO dates (`2026-10-15`) and slash dates (`10/15`, `15/10`). `weekend` and
  `weekday` are words, not dates: "Plan the weekend" has no due date.
- An amount of time is a date only right after `in`. Without it the words stay in the title:
  "Call 30m", "Rest 3 days", "Plan the week", "Renew within 3 days" and "Review 3 days from now"
  have no due date.
- A date phrase is made of whole words: it starts at the start of the text or after a space,
  and ends at a space, the end of the text, or one of `. , ! ? ; )`. "Send Monday's report
  tomorrow" is due tomorrow, and "Call Ana (tomorrow)", "Plan Friday/Saturday" and "Ship it
  tomorrow-ish" have no due date.
- Phrases about the past are not dates and stay in the title: `yesterday`, `last night`,
  `last <weekday>`, `past <weekday>`, `<weekday> last week`, `last week|month|year` and
  `N days|weeks|... ago`. "Review notes from last friday" has no due date.
- Times: `3pm`, `3:30pm`, `14:00`, optionally after `at`, before or after a date phrase. A time
  without a date means today if that time is still ahead, otherwise tomorrow.
- Weekdays:
  - A bare weekday or `this <weekday>` is the next occurrence on or after today (today
    included). `<weekday> this week` is the same as `this <weekday>`.
  - `next <weekday>` is that weekday in the following week (Monday-start, or by the week start
    of section 2.1). On Tue 2026-10-06, `next friday` is 2026-10-16; on Sun 2026-10-04,
    `next monday` is 2026-10-05. With `sunday`, on Tue 2026-10-06 `next sunday` is 2026-10-11,
    not 2026-10-18. `<weekday> next week` is the same as `next <weekday>`.
  - `next week` is the Monday in the following week (section 2.1).
  - A weekday directly followed by another date (only spaces or a comma between them) is part
    of the title, and the other date is the due date: "Call Ana about Saturday tomorrow at 3pm"
    is due tomorrow at 15:00 with the title "Call Ana about Saturday", and "Party Saturday
    oct 17" is due on 2026-10-17 with the title "Party Saturday". A time is not another date
    ("Call wed 3pm" is Wednesday at 15:00); `in N hours|minutes` is.
- Full weekday names always count. The short names (`mon`, `tue`, `tues`, `wed`, `thu`, `thur`,
  `thurs`, `fri`, `sat`, `sun`) are also plain words ("Buy sun cream", French "Appeler mon
  frère"), so one only counts as a date when:
  - `on`, `next`, `this`, `by`, `due` or `every` is right before it;
  - a time, the name of a time of day (section 5.6), `this week` or `next week` is right after it
    ("Call wed 3pm", "Gym fri morning", "Meet fri next week");
  - or it is the last word: nothing follows it but spaces, punctuation (`. , ! ? ; )`) and labels,
    projects, priorities or other text the parser took out. "Call mom mon" is due on Monday, and
    so is "Call mom mon @home p2". Words that stay in the title do follow it ("Rest sat for 30m"
    and "Notes we sat yesterday" have no date). The last word does not count right after `the`,
    `and`, `or`, `&`, `to`, `until`, `till`, `through` or a dash between spaces: "Sit in the sun",
    "Open sat and sun" and "Trip fri to sun" have no date.
- Dates without a year that already passed this year roll to next year (`jan 15` in October
  is next January). A date equal to today stays today.
- Slash dates follow the device locale's day/month order (`en-US`: month/day; most other
  locales: day/month). When the first number can't be a month (`15/10` in `en-US`) the order
  flips. ISO dates are unambiguous.
- The connector words `on`, `by` and `due` directly before a date phrase, and `at` directly
  before a time, are removed together with the date.
- When a text has more than one date phrase (apart from the weekday rule above), the first is
  the due date and the others stay in the title: "Book Friday dinner tomorrow" is due on
  Friday with the title "Book dinner tomorrow".
- A label, project or priority is never part of a date phrase. One inside a phrase splits it
  in two, and the first part is the due date: "Call tomorrow @home 3pm" is due tomorrow
  (date-only) with the title "Call 3pm". A connector word does not reach across one either:
  "Pay rent by @money friday" is due on Friday with the title "Pay rent by".
- There are no date ranges. `to`, `until`, `through`, `till` or a dash between two dates or
  times leaves two phrases, and the first is the due date: "Trip friday to sunday" is due on
  Friday with the title "Trip to sunday", and "Meeting tomorrow 3pm to 5pm" is due tomorrow
  at 15:00 with the title "Meeting to 5pm". A range written as one word ("3-5pm") is not a
  date phrase.
- `now` is never a date.
- The `!` today shortcut has one rule in every entry point: a standalone `!`, a leading `!`
  (not followed by a priority token such as `!1` or `!high`) or a trailing `!` means today
  (date-only). A `!` inside the text ("Hello! world") is not a date. It works even when the
  parser is disabled.

### 5.2 Recurrence

- `every N day|days|week|weeks|month|months|year|years`, `every day|week|month|year`.
- Shorthand `daily`, `weekly`, `monthly`, `yearly`, `annually`, `biweekly`, `fortnightly`
  (biweekly and fortnightly = every 2 weeks). Shorthand counts when it is the whole remaining
  input or its last word ("Water plants daily"), not when other words follow it ("weekly
  standup", "daily review tomorrow").
- `every <weekday>` (full or short name) means weekly, with the due date on the next occurrence of that
  weekday (today included) unless the input has another date. A time after it applies ("every
  monday 10am").
- The API mapping is unchanged (monthly is `repeat_mode` 1; `every N months` for N > 1 and
  yearly use day approximations, as today).
- **Set days** (section 27). These phrases name a repeat pattern. They all start with `every`, and
  `[N]` is an optional number from 1 to 99:

  | Phrase | Pattern |
  |---|---|
  | `every weekday`, `every workday`, `every working day` | `weekly`, Monday to Friday |
  | `every mon and thu`, `every mon, wed and fri` (two or more weekdays, full or short names, separated by `,`, `and`, `&` or `, and`) | `weekly`, those days |
  | `every [N] week(s) on <weekday or weekdays>`, `every [N] week(s) on weekdays` | `weekly`, every N |
  | `every first\|second\|third\|fourth\|last <weekday>` (also `1st` to `4th`), `every [N] month(s) on the first <weekday>` | `monthly-weekday` |
  | `every first\|last working day` (also `workday`, `weekday`, `business day`), `every [N] month(s) on the last working day` | `monthly-working` |
  | `every 15th of the month`, `every [N] month(s) on the 15th` (the `th` may be left out) | `monthly-date` |
  | `every last day of the month`, `every [N] month(s) on the last day` | `monthly-date`, the last day |

  `of the month`, `of each month` or `of every month` may follow the phrases without `month(s) on`.
  - Without `every` nothing repeats: "Submit expenses last working day of the month" stays a title.
  - The due date is the pattern's first day, today included, unless the text has another date. A
    time or a named time after the phrase applies to it ("every weekday 9am"), and when that moment
    has passed today it is the pattern's next day.
  - A pattern Vikunja repeats by itself (section 27.2) is that plain repeat: "every 2 weeks on
    monday" is every 2 weeks, due on a Monday, and "every month on the 15th" is monthly, due on a 15th.
  - In the corpus `recurrence` holds `interval` and `unit` as always, and `pattern` when the phrase
    names one that is kept.

### 5.3 Places

A phrase that names a saved place (section 11.7) asks for a location reminder: "Call mom when I
get home" is the title "Call mom" with a reminder on arriving at Home. The parser reads it only
when the app gives it the saved places (their ids and names); without places, or with the parser
off, the words stay in the title. The corpus parses every case with its `places`.

- The phrase is a lead-in and a place name. Arriving: `when I get`, `when I get to`, `when I get
  back`, `when I get back to`, `when I arrive`, `when I arrive at`, `when I arrive in`, `when I
  arrive back at`, `when I'm`, `when I am`, `when I'm at`, `when I am at`, `when I'm back`, `when
  I am back`, `when I'm back at`, `when I am back at`, `when I come`, `when I come to`, `when I
  come back`, `when I come back to`, `when I reach`, `once I get`, `once I get to`, `once I'm`,
  `once I'm at`, `arriving at`. Leaving: `when I leave`, `when I'm leaving`, `when I am leaving`,
  `when I get out of`, `once I leave`, `leaving`. `the ` or `my ` may stand before the name.
- Matching ignores case, and a curly apostrophe (’ or ‘) counts as a straight one, in the
  phrase and in the place name ("when I’m at Mom’s").
- The phrase is made of whole words: no letter, digit or apostrophe directly before it or after
  it. "when I get homework done" names no place.
- A phrase that starts with `when` or `once` counts anywhere in the text. `leaving` and
  `arriving at` count only at the start of the text or at its end (where only spaces and
  `. ! ?` follow): "Take the keys leaving home" is a reminder, "Stop leaving work late" is not.
- When several phrases match, the longest wins, and between equally long ones the earliest.
  Only one place is read. Two saved places with the same name (ignoring case): the one whose id
  comes first in character-code order.
- The phrase leaves the title together with what joined it to the rest: at the start, the
  spaces and `, ; : -` after it ("When I get home, call mom" is "call mom"); at the end, the
  spaces and `, ; : -` before it and the `. ! ?` after it ("Call mom, when I get home." is "Call
  mom"); in the middle, a `,` or `;` right after it (spaces between allowed): "Buy milk, when I
  get home, and bread" is "Buy milk, and bread".
- A phrase that would leave no title is not read: "When I get home" stays the title.
- The place is read before labels, projects, priority, recurrence and dates, so no word of the
  phrase is read as anything else; the rest of the text is parsed as usual ("Buy milk when I
  leave work tomorrow #errands").
- The reminder uses the default radius (200 m). It is written as `location_reminder.<taskId>`
  once the task has its server id (section 11.7).

### 5.4 Length

`for` and a length give a task a time block (section 16).

- A length is a whole number of hours, minutes or both, in whole words: `for 30m`, `for 90 min`,
  `for 2 hours`, `for 1h30m`, `for 1h 30m`. The units are `m`, `min`, `mins`, `minute`, `minutes`,
  `h`, `hr`, `hrs`, `hour` and `hours`, in any case. A digit must follow `for`: "Gift for mum" and
  "Table for 4" have no length.
- A length is not part of a date phrase and does not split one: dates are read as if its words were
  not there. "Call tomorrow for 1h at 9am" is tomorrow at 09:00.
- When the text also has a time of day (`in N hours|minutes` counts), the length is 1 minute to
  12 hours and the block ends by the next midnight, the task gets a block: the start is that time,
  the end is the start plus the length, the due date is that day, date-only, and the words leave the
  title. "Call at 3pm for 30m" is due today (date-only), 15:00 to 15:30, with the title "Call".
- Otherwise the words stay in the title and dates are read as usual. "Call for 30m" has no due date;
  "Call tomorrow for 30m" is due tomorrow with the title "Call for 30m"; "Workshop at 11pm for 2h" is
  due at 23:00 with the title "Workshop for 2h".
- `for` with a number and `days`, `nights`, `weeks`, `months` or `years` is never a date phrase and
  stays in the title. "Pay for 3 months" has no due date.
- A time without a length is still a due time. "Call at 3pm" is due at 15:00 and has no start date.

### 5.5 Pro phrases

Only with Pro on (decision 26, the parser option `pro`). With Pro off the same text is read as
before: these words stay in the title.

- **A person** (decision 8): the title starts with a known person's name and a colon, then a space:
  `Jan: send the plan`. The name is one to three words and is matched by section 21.5 (title, alias,
  unique first name); an unknown or ambiguous name stays in the title. The prefix leaves the title,
  the result has `person` (the label id) and the task becomes that person's promise to you.
  `for Jan:` at the start makes it your promise to them (`personMine`). An unknown name here stays
  in the title; only `$` (below) makes a new person.
- **A person with `$`**, in both syntax modes and anywhere in the text: `$` right after the start or
  a space, then a name that starts with a letter (`$Lalith`) or a quoted name (`$"Jan de Vries"`),
  ending at a space, the end or one of `. , ; : ! ? )`; a `:` right after the name belongs to the
  phrase (`$Lalith: call back` is "call back"). `$50` and `US$` stay. `for` and spaces just
  before it (`for $Priya`) make it your promise to them; otherwise it is their promise to you. The
  name is matched by section 21.5: one match gives `person` with that id; no match gives a **new
  person**, `person` with `id` null and `name` (the name as written, quotes removed, spacing
  collapsed), made when the task is saved (section 21.5); an ambiguous name stays in the title.
  Only the first `$` phrase is read, and none after a `Jan:` prefix; the rest stay in the title.
  The phrase leaves the title. Apps offer the people as suggestions after a typed `$`; picking one
  writes `$Name`, or `$"Full Name"` when it has a space.
- **Who it was promised to** (section 21.6): when the text has exactly two `$` phrases and exactly
  one of them follows `for`, both are read: the plain one is the owner (`person`, their promise)
  and the `for` one is who it was promised to (`requester`, with `id`, or `id` null and
  `name` for a new person). `$Jan site list for $Priya` is Jan's promise to Priya. An ambiguous
  name in either place leaves the text read without this rule (the first phrase only). Any other
  number or mix of `$` phrases is read as before.
- **A check date:** `check on` and a date phrase (`check on 3 feb`, `check on monday`), only in a
  text that also has a person, gives `checkOn`: that local day (a time of day in the phrase is
  dropped). The phrase is not read as a due date and leaves the title. Without a person the words
  stay in the title and the date is read as usual.
- **A start date:** `starts` and a date phrase (`starts monday`, `starts next week`, `starts 3 Nov
  9am`) gives `start`: the date, at local midnight without a time. The phrase is not read as a due
  date and leaves the title. A start date and a length (section 5.4) in one text: the length's block
  wins and `start` is the block's start.
- **An estimate:** `~` and a length without spaces: `~10m`, `~45min`, `~1h`, `~1h30`, `~1h30m`, `~2h`
  (1 minute to 24 hours) gives `estimate` in minutes and leaves the title. `~` before anything else
  stays.
- **A flag:** the word `!flag` (any case) gives `flag: true` and leaves the title.
- **A request:** `req:` at the very start gives `request: true` (triage, section 21.10) and leaves
  the title.

### 5.6 Times of day

The names of the account's times of day (section 23.1, `Morning`, `Noon`, `Afternoon` and `Evening`
by default) are time words. A name is matched without regard to case, as whole words (a name of
more than one word matches those words with single spaces between them).

- **After a date:** a name directly after a date phrase (only spaces between, or `at`) is that
  date's time: "Gym tomorrow morning" is due tomorrow at 09:00 with the title "Gym", and "Lunch
  friday at noon" is due on Friday at 12:00. A bare or `this` weekday whose day is today moves to
  next week when that time has passed, as with "friday 9am" (section 5.1).
- **After `at`:** `at <name>` without a date is a time, like "at 3pm": "Call at noon" is today at
  12:00 when that is still ahead, otherwise tomorrow. It can stand before a date: "at noon
  tomorrow".
- **`this <name>`** is today at that time, also when it has passed: "Call this afternoon" is due
  today at 15:00.
- **`tonight`** is today at the evening time (section 23.1). Without an evening time it is a word
  of the title.
- **On its own** a name is a word of the title: "Morning run" and "Call mom evening" have no due
  date. A name after a phrase that already has a time stays in the title too: "Call tomorrow 3pm
  evening" is due tomorrow at 15:00 with the title "Call evening".
- A name that is also a word of section 5.1 (`today`, `tomorrow`, `tonight`, `now`, a weekday or a
  month, `next`, `this`, `last`, `in`, `at`, `on`, `by`, `due`) is never read as a time of day.
- No other word is a time of day: `midnight`, `midday` and `night`, and `noon` or `morning` once
  they are no longer names, are words of the title.
- Cases in `nlp-corpus-v1.json` are parsed with the default times of day unless they give `times`.

### 5.7 Chinese quick-add rules

Both apps also support a conservative set of Simplified Chinese quick-add expressions (pinned by
`nlp-corpus-v1.json`), designed to avoid false positives in unspaced Chinese text:

- **Full-width triggers and priority:** full-width `＃` / `＠` (Todoist) and `＋` / `＊` (Vikunja)
  work alongside ASCII triggers, including directly after CJK characters or Chinese punctuation
  (`买菜，＠生活`, `买菜，＃生活`, `开会，！高`) without spaces. Half-width or full-width `!` / `！`
  supports `!紧急` (4), `!高` (3), `!中` (2), `!低` (1) (and `！1`–`！4` in Vikunja mode),
  requiring a non-word boundary after the priority word so compound words such as `！高级` stay
  untouched. Standalone, leading or trailing `！` acts as the today shortcut like `!`.
- **Dates and times:**
  - Relative days: `今天`, `明天`, `后天`, `大后天`, and `今晚` / `今天晚上` (today at the evening
    time, or today at the clock time when immediately followed by one, e.g. `今晚8点`).
  - Explicit calendar dates: `[YYYY年]M月D日|号` (forward-dated when the year is omitted).
  - Relative periods: `下周` / `下个星期` / `下个礼拜` (next week start per section 2.1, respecting
    `weekStart`) and `下个月` / `下月`.
  - Relative offsets: `N分钟后`, `N小时后`, `半小时后` (exact time), and `N天后`, `N周后`, `N个月后`,
    `N年后` (date-only). Bare amounts without `后` (`30分钟快手菜`) are not dates.
  - Weekdays: `下周X` resolves to that weekday in the following week (respecting `weekStart`), while
    `本周X` / `这周X` resolves to the next matching weekday on or after today (today included, moving
    to next week if paired with a time that has already passed today). Bare `周X` / `星期X` / `礼拜X`
    is conservative: it never matches when followed by `的` (`整理周一的会议纪要`), and otherwise
    only counts as the weekday of `每周X`, before a time/period (`周五下午3点`), or at the start or
    end of the remaining text (`周五交周报`, `交周报周五`).
  - Clock times and periods: `[凌晨|早上|早晨|上午|中午|下午|傍晚|晚上]H点[半|MM分|一刻|三刻]`
    (Arabic digits or Chinese numerals when paired with a period or minutes), period + `HH:MM`
    (`下午3:30`), and period words directly after a date (`明天上午`, `明天中午`, `今天下午`) mapped
    to the account's times of day. Bare period words (`买下午茶`) stay in the title.
  - Past phrases (including any time or period directly attached to them, e.g. `昨天`, `昨天下午3点`,
    `前天`, `昨晚`, `上周X`, `上个月`, `去年`, `N天前`) and parenthesized or quoted spans
    (`找小王（明天）`, `找小王（明天下午3点）`) are not due dates.
- **Recurrence:** `每天`, `每周`, `每两周` / `每隔一周`, `每月` / `每个月`, `每年`, `每N天|周|个月|年`,
  `每周X` (weekday anchor, same as `every <weekday>`), and set-day phrases `每个工作日`,
  `每周一、三、五`, `每月15号`, `每月最后一天`. `每日` is intentionally excluded to avoid compound
  nouns such as `购买每日坚果`.
- **Length (time blocks):** `持续|时长|共|为期` followed by hours/minutes (`持续30分钟`, `持续1小时30分`,
  `持续半小时`) follows the same time-block rules as `for 30m` (section 5.4).

---

## 6. Routine history

Routine carriers keep using `<!-- vicu-routine:v1:<base64url JSON> -->`. This section adds the
archive and changes the merge.

### 6.1 Limits

- The decoded JSON of a main carrier or an archive part must stay at or below **384 KiB**
  (393,216 bytes). The hard reject limit stays 512 KiB, so older clients can still read it.

### 6.2 Rolling window and pruning

- The main carrier keeps occurrences whose `scheduledDate` is within the last **400 days**
  (cutoff = today - 400 days). If the payload would still exceed 384 KiB, the cutoff moves
  forward in steps of 30 days until it fits.
- Pruning happens on write. The effective cutoff is the later of the computed cutoff and the
  existing `prunedBefore` (it never moves backwards). Occurrences with `scheduledDate` before
  the effective cutoff move to the archive first; only after the archive write succeeds does the
  main carrier drop them and set `prunedBefore` to the effective cutoff (a local `YYYY-MM-DD`).
  An empty `prunedBefore` means nothing was pruned yet.
- The effective cutoff never passes today. For an `after_completion` routine it also never
  passes the `scheduledDate` of the latest completion (section 6.5), or `firstDueDate` before
  any completion, so the record the schedule counts from always stays in the main carrier
  (a chore left undone for more than 400 days would otherwise never advance).
- `prunedBefore` only moves when at least one occurrence was archived.

### 6.3 Merge

- `prunedBefore` = the later of the two values.
- Occurrences: union of keys; for a key in both, last-write-wins by `modifiedAt` (compare
  parsed instants, not strings), ties broken by the larger `modifiedBy`.
- Then **drop** every occurrence whose `scheduledDate` is before `prunedBefore`; those live in
  the archive. This stops pruned history from flapping back in.
- Definition: last-write-wins by `definition.updatedAt` (parsed), ties by `updatedBy`.
- Timestamps are written as UTC ISO-8601 with exactly three fraction digits
  (`2026-10-06T08:00:00.000Z`).
- A **placeholder** is a `NOT_LOGGED` record an app writes on its own for a missed day (section
  6.7), not because a person logged it. Its `modifiedAt` is `1970-01-01T00:00:00.000Z`, so any
  record a person wrote wins the merge, also one a device saw only after it wrote the placeholder.

### 6.4 Archive parts

- An archive part is a **done** task in the same project as the routine's main carrier, with
  title `Vicu routine archive` and a description holding only the marker
  `<!-- vicu-routine:archive:v1:<base64url JSON> -->`.
- JSON: `{ "version": 1, "routineId": "<id>", "part": <int, 1-based>, "occurrences": { "<key>": <occurrence record> } }`.
- Reading the history of a routine = the main carrier's occurrences plus the union of all
  archive parts with that `routineId` (any part number, duplicates allowed), merged per key
  with the same last-write-wins rule. The main carrier wins over the archive for the same key
  only when it is newer by the same rule.
- Writing: append moved occurrences to the part with the highest `part` number if the result
  stays within 384 KiB; otherwise create a new part with `part + 1`. A change to an archived
  occurrence is written to the part that holds its key.
- Archive parts are metadata: hidden from every task list, search, badge and count, like
  routine carriers (both apps already hide any description containing `vicu-routine:`).
- Archive parts are never deleted automatically. Deleting a routine deletes its parts.
- Older app versions treat archive parts as malformed routine carriers (hidden from lists).

### 6.5 Schedules

- `after_completion`: the next due date is the latest **completion date** plus
  `intervalDays` (it used to count from the scheduled date).
  - The completion date of a `COMPLETED` occurrence is the local date of its `loggedAt` in the
    occurrence's `timeZoneId` (the device zone if that is missing or unknown). Without a
    `loggedAt` it is the occurrence's `scheduledDate`.
  - "Latest" is the largest completion date over all `COMPLETED` occurrences (main carrier
    only; the latest completion is never old enough to be archived).
  - Before the first completion the due date is `firstDueDate`.

### 6.6 Migration

Android 1.8.x kept pruned history in a phone-only table. On first launch of 1.9.0, Android
uploads that table into archive parts (merged with any existing parts), then treats the table
as a cache.

### 6.7 Routine definition fields

Routines have one type for the user: a name, one to five times and a schedule. There is no
health or chore choice, no subtype, no amount or unit and no named periods. Older app versions
still read these fields (mobile up to 2.2 fails to decode a routine without `kind` or a slot
without `label` and `period`; desktop up to 2.2 trims `amount` and `unit`), so every write keeps
them with these values:

- `kind`: `"CHORE"` when the schedule is `after_completion`. Otherwise `"HEALTH"` for a new
  routine; an edit keeps the stored kind unless the schedule changes to `after_completion`.
- `healthSubtype`: `null`. `amount` and `unit`: `""`.
- Each slot keeps its `id`, its `followUpMinutes` and any unknown fields across edits (history
  is keyed by slot id).
- A slot's `label` is its time as `HH:MM` (24-hour, two-digit hours).
- A slot's `period` follows its time and is unique within the routine: before 12:00
  `"MORNING"`, before 17:00 `"AFTERNOON"`, otherwise `"EVENING"`; when that period is taken by an
  earlier slot (slots in time order), the first free one of `"MORNING"`, `"AFTERNOON"`,
  `"EVENING"`, `"ANYTIME"`, `"HOME"`. Older editors key slots by period, so a routine has at
  most five slots.

Neither app shows `kind`, `healthSubtype`, `amount`, `unit`, `label` or `period`, and none of
them changes what is shown. (The mobile app still writes explicit `NOT_LOGGED` records for the
missed days of a `HEALTH` calendar routine, which older versions expect; it changes nothing on
screen. Those records are placeholders, section 6.3.) Status of an occurrence on a past date:

- `calendar` schedule: an occurrence without a record (or still `PENDING`) on a date before
  today is shown as **Not logged**.
- `after_completion` schedule: the due occurrence stays due (`PENDING`) until it is completed
  or skipped, and is shown on today when its due date has passed (section 6.5). It is never
  marked Not logged.
- Routines have no overdue state.

### 6.8 Writing a carrier

- A write reads the server's copy of the main carrier, merges the change into it (6.3) and sends
  the result as a JSON Patch: `PATCH tasks/{id}` with `Content-Type: application/json-patch+json`.
  The first operation is `{"op": "test", "path": "/description", "value": <the description it
  read>}`, followed by `replace` operations for `title`, `description` and the fields of section
  10.2 (`done`, `due_date`, `repeat_after`, `repeat_mode`, `reminders`). When the test fails,
  Vikunja applies none of it and answers 422: the carrier changed since it was read, so the app
  reads it again, merges and sends again. A 304 means the server already holds the result.
  (`If-Match` cannot do this: Vikunja 2.4 ignores it on `PATCH`. A JSON Patch body may exceed the
  1 MiB that a merge patch is limited to, which the test operation needs for the largest
  carriers.)
- **Read back.** Vikunja 2.4 checks the test and stores the result in two steps, so two writes
  that arrive at the same moment can both pass the test, and the one stored last removes what the
  other wrote; on an SQLite server one of them fails with a 500 ("database is locked") instead. So
  a write that went through waits half a second, reads the carrier again and merges what it sent
  into it: when that changes the server's copy, something it sent was lost, and it sends the merge
  (a further write, tested as above). A 5xx answer is treated like a 422, after a short wait. At
  most four writes in all, then the app reports the write as failed.
- **Lost changes.** When a refresh brings a carrier the app has a copy of (the one it last wrote
  or read), and the server's copy lacks records of that copy that this device wrote (`modifiedBy`
  is its device id, `modifiedAt` within the last 7 days) or holds older ones, or lacks a definition
  change this device made in that time, the app writes those again (a carrier write as above, its
  local side only those records and that definition). Records of other devices and older ones are
  left to the server, so an old copy never brings back what another device archived.
- An archive part (6.4) that already exists is written the same way, with `description` only, and
  read back the same way: the write is done when the part holds every record it sent, or a newer
  one.
- **Same state, first record kept.** Where the merged result would replace the server's record of
  an occurrence with one of the same `status` and `note`, the write sends the server's record
  instead: the occurrence was already in that state (a screen or notification that was out of
  date), and the record of whoever logged it first stays. The merge itself (6.3) is unchanged.
- A carrier this version cannot read is never written (section 10.7).

### 6.9 Shared routines

A routine can be shared with the people of a project the user already shares (section 9.1).
Apps never create or share a project for it.

- **Flag.** `definition.shared: true` marks a shared routine; missing or `false` means private.
  Only the routine's **owner**, the user who created its main carrier (`created_by`), changes it.
- **Where it lives.** The main carrier and its archive parts are in the project the routine is
  shared through. Everyone who can see that project sees the routine: its direct shares, the
  members of a team it is shared with and the people a parent project is shared with. A flagged
  routine whose project has no other members (section 9.1) behaves as private: no shared mark,
  no names.
- **Who reads it.** Section 10.3 has one exception: a main carrier another user created is read,
  merged and written when its definition has `shared: true`. An archive part counts when its
  `routineId` belongs to a routine the app reads, whoever created it: a part a member wrote while
  the routine was shared stays part of its history after the owner stops sharing it (routine ids
  are random, so no other routine's part has that id). Other users' private routines, archive
  parts of routines the app does not read, and every other kind of hidden task of another user
  stay ignored.
- **Sharing** (the owner, online only): first move the archive parts into the project (a merge
  patch with `project_id`), then one carrier write (6.8) that also has
  `{"op": "replace", "path": "/project_id", "value": <project id>}` and sets the flag. **Stopping**:
  one carrier write that clears the flag and moves the carrier to the owner's Inbox, then move
  the archive parts there. Moving a shared routine to another project is sharing it again.
- **Which people.** The people a routine can be shared with are the members (9.1) of the
  **eligible** projects: shared, not archived, and the user's permission there 1 or 2. A person
  whose permission (9.1) is 0 in every eligible project is listed but cannot be picked ("Can view
  only"). When the person picked is in one eligible project the routine goes there; when they
  are in several, the user picks the project, and the one the routine is already in comes first.
- **Who can do what.**

| | Owner | Member with permission 1 or 2 | Member with permission 0 |
|---|---|---|---|
| See it, its status and its history | yes | yes | yes |
| Complete, skip or undo an occurrence, whoever logged it | yes | yes | no |
| Edit name, times, schedule, icon and colour | yes | yes | no |
| Reminders | yes | yes, unless turned off for themselves | none |
| Hide it for themselves | no | yes | yes |
| Stop sharing, move, archive, delete | yes | no | no |

- **Who logged it.** A person's change to an occurrence of a shared routine writes
  `"loggedBy": {"userId": <their user id>, "deviceId": <the record's modifiedBy>}` on the record.
  Apps name the person only when `loggedBy.deviceId` equals the record's `modifiedBy`, because a
  version that does not know `loggedBy` keeps the old one when it logs the slot again; otherwise
  they name nobody. Placeholders (6.3) and private routines have no `loggedBy`.
- **Per person.** Turning the reminders of a shared routine off, and hiding it, are the account's
  own synced preferences (`routine_reminders.<routineId>`, `routine_hidden.<routineId>`, section
  11.3), never part of the routine. A hidden routine leaves that person's lists, widgets and
  reminders, and the routine settings list it so it can be shown again.
- **Texts.** The control is "Share with", with "Only you" first and each eligible person by display
  name (9.3). Under it: "Visible to you and Maya" (9.3, everyone in the project), and "Kept in
  {project}", or a "Keep in" choice listing the eligible projects, each with its "Visible to" line
  and "Yours" on the user's own projects. A member sees "Shared by Maya" instead of the control.
  The explanation next to the label: "A shared routine is kept in a project you share with that
  person, so everyone in that project can see it and tick it off. Only people you already share a
  project with are listed; to share with someone else, share a project with them first, in Vicu or
  in Vikunja. Deleting that project deletes the routine and its history for everyone, and if you
  lose access to the project, you lose the routine." A shared routine's card says "Shared with
  Maya" ("Shared with Maya and Sam", "Shared with Maya, Sam and Lee"; the owner's view) or "Shared
  by Maya" (a member's view). A finished occurrence of a shared routine says "Done by Maya",
  "Skipped by Maya", "Done by you" or "Skipped by you". Deleting a project that holds shared
  routines adds "It also holds the shared routine "Feed the cat". Deleting the project deletes the
  routine and its history for everyone." ("the shared routines "A" and "B"" for more), and that
  question is asked even when the app's delete confirmations are turned off; archiving it adds
  "Shared routines in it can't be ticked off until it is restored."
- **Vectors.** The `routine-archive-v1.json` blocks `writeKeep` (the same-state rule of 6.8),
  `sharedVisibility` (which carriers and archive parts an app reads) and `loggedBy` (when a name is
  shown); the placeholder rule is in `merge`.

### 6.10 Routines on Today

Today lists the routines that still have an open occurrence today, one row per routine (not one
per time), so a day with many routines stays short:

- A routine's row stands for its earliest open occurrence of the day, by time. It shows that time
  and, when the routine has more than one occurrence today, how many of them are finished
  (completed or skipped) out of all, as `1/3`. Checking or skipping the row acts on that
  occurrence; the row then stands for the next open one.
- A row is **due now** when its time is at most `soonMinutes` (120) after the current local time,
  or has passed. An `after_completion` occurrence carried to today from an earlier date is due now.
- Rows are ordered by time, then by name.
- The section shows at most `limit` due-now rows: a device setting of 1, 2, 3, 5 or all, 2 unless
  changed. The other rows (due now past the limit, and not due now) are one line: `{n} later today`
  when none of them is due now, else `Show {n} more`. The line opens them in place, in the same
  order, and becomes `Show less`; leaving Today closes it again.
- The header (`Routines` with the finished and scheduled occurrences of the day, as before) folds
  the section away: folded, only the header shows. Folded or not is kept per device and never
  syncs, like the other folding sections (13.3).
- The `todayRoutines` vectors of the fixture pin the rows, their order, the limit and the line.

### 6.11 Routine trend

A routine's history (opened from the routine; nothing of it shows on the routine's card or on
Today) starts with a summary line and a month of days, one mark per day, and for a `calendar`
routine twelve weekly bars. Both apps work it out from the definition as it is now, the routine's
whole history (section 6.4) and the local day:

- **The day of a record.** A record counts on its `scheduledDate`. For an `after_completion`
  routine a `COMPLETED` record counts on its completion date instead (section 6.5): the day it
  was done, which may be later than the day it fell due.
- **What a day holds, `calendar`.** On a day up to today: one occurrence for each slot of the
  definition when the schedule runs that day and the day is not before `activeFrom`, and one for
  any other slot with a record that day. An occurrence has its record's status; without a record,
  or still `PENDING`, it is missed before today (Not logged, section 6.7) and open on today. A
  day after today holds nothing.
- **The state of a day, `calendar`**, from its occurrences:
  - `none`: no occurrences.
  - `skipped`: every occurrence was skipped.
  - `done`: at least one was completed, and none is missed or open (a skipped time beside a
    completed one does not count against the day).
  - `part`: at least one was completed and at least one is missed or open.
  - `open`: none completed and at least one open (today, still to do).
  - `missed`: none completed and at least one missed.
- **The state of a day, `after_completion`**: `done` when a completion counts on it; else
  `skipped` when a `SKIPPED` record does; else `open` when the day is today, the due date (6.5)
  is today or earlier and no `SKIPPED` record is scheduled on that due date; else `none`. There
  is no `missed` and no `part`.
- **In a row** (`calendar` only): walk back from today to the routine's first day (the earlier
  of `activeFrom` and its earliest record). A `done` day adds one. A `none`, `skipped` or `open`
  day, and today while it is `part`, is passed over. A `missed` day, or a `part` day before
  today, ends the walk. An `after_completion` routine has no run.
- **The last 30 days** (today and the 29 days before it): `done` is the number of completed
  occurrences, `expected` is `done` plus the missed ones. Skipped and open occurrences are in
  neither. For an `after_completion` routine `done` is the number of completions that count on
  those days, and nothing is expected.
- **Weeks** (`calendar` only): the twelve weeks that end with today's week (Monday weeks, or by
  the week start of section 2.1; a case's `weekStart` in the vectors), each with the
  same `done` and `expected`. A bar is `done / expected` high; a week that expects nothing has
  none.
- **The summary line**, `calendar`: `No history yet` while `done` and `expected` are both 0;
  else `{done} of {expected} in the last 30 days`, with `{n} in a row · ` before it when the run
  is 2 or more. `after_completion`: `No history yet` while it was never completed; else
  `Not done in the last 30 days`, `Done once in the last 30 days` or
  `Done {n} times in the last 30 days`.
- Marks use the routine's own colour (the Routines colour without one): filled for `done`, a pale
  fill for `part`, a ring for `skipped`, a small neutral dot for `missed`, nothing for `open` and
  `none`. Today is outlined. The day picked lists its occurrences under the month, in time order.
- The `trend` vectors of `routine-archive-v1.json` pin the day states, the run, the counts, the
  weeks and the line.

---

## 7. Completion hold

When the user completes a task in a list, the row does not vanish at once. The completion itself
is written immediately (`{ done: true }`); the hold only decides how long the row stays visible,
so the user can see what happened and change their mind. Constants (the fixture block
`completion`): hold 5000 ms, toast 6000 ms, toast text "Completed" for one task and
"{n} completed" for two or more, action label "Undo".

### 7.1 States

A completed row is **held** (still in the list, shown as done) or **collapsed** (gone from the
list, still done on the server). An open row that is completed becomes held; a held row becomes
collapsed; a held row can go back to open (undo).

### 7.2 Hold

- The hold ends **5 s after the later of the completion and the last moment the row stopped
  being engaged**. A row is *engaged* while the pointer is over it or keyboard (or assistive)
  focus is on it. While engaged the hold cannot end; when both the pointer and the focus have
  left, a full 5 s starts again.
- Engagement is tracked from before the completion: a row completed with the pointer already on
  it is engaged, so its hold starts when the pointer leaves. Completing with the keyboard and
  moving focus to the next row at once starts the 5 s at that moment.
- **Leaving the view** (navigating to another list or screen) ends every hold at once: all held
  rows collapse at that instant, whether or not they are engaged.
- Completing a row that is already held or collapsed does nothing (the first deadline stays).
- Undoing a held row (unchecking it) sends `{ done: false }`, returns it to open and cancels its
  hold; no toast is shown.

### 7.3 Toast

- When a row collapses, it joins the toast: if no toast is showing a new one appears with
  "Completed" and Undo; if one is showing, its count grows ("2 completed", "3 completed") and
  its 6 s clock restarts.
- While the pointer is over the toast or focus is on it, it cannot expire; when both have left,
  a full 6 s starts again (the same rule as the hold).
- When the clock runs out the toast disappears; the rows stay collapsed.
- Undo on the toast sends `{ done: false }` for every row the toast covers, returns them to open
  and removes the toast. Rows that are still held are not affected and are not in the toast.
- A completion after the toast is gone starts a new toast with "Completed".
- The toast survives navigation; leaving the view only collapses the held rows (and adds them to
  the toast).

### 7.4 Vectors

`completion.vectors` in the fixture are event sequences. Times are milliseconds from the start
of the sequence. Events: `complete`, `hoverStart`, `hoverEnd`, `focusIn`, `focusOut` (a row id in
`row`, or `"target": "toast"`), `navigate`, and `undo` (`"via": "row"` with a row id, or
`"via": "toast"`). Each `expect` entry is the state after every event up to and including its
`at`, with the timers due at that time already fired; a timer due at the same instant as an event
fires first. `held` and `collapsed` are row ids in ascending order, `toast` is the text shown or
`null`. Rows in the vectors start open.

### 7.5 A repeating task completed on two devices

Vikunja moves a repeating task on (a new due date, open again) from the dates it holds when
`{ done: true }` arrives. A second completion of the same occurrence, sent later by a device that
was offline or showed an old copy, would move it on again and skip an occurrence. So:

- A completion remembers the **completed due**: the task's `due_date` as the app held it when
  the user completed it. A queued completion stores it with the change.
- Before the completion of a task the app holds as repeating (`repeat_after` above 0, or
  `repeat_mode` not 0) is sent, directly or from the queue, the app reads the task and decides
  (`repeatCompletion` vectors):
  - the server's task is done: **skip**;
  - the server's task does not repeat: **send**;
  - the server's `due_date` is the same instant as the completed due (no date on both sides is
    the same): **send**;
  - otherwise: **skip**. Another device completed this occurrence already.
- **Skip** sends nothing, counts the change as done, and the app shows the server's task. It is
  not an error and is not reported to the user.
- When the task cannot be read because the server cannot be reached, a direct completion is
  queued and a queued one waits, as for any change. A 404 is handled as for any change.
- A task the app holds as not repeating is completed without the read. A queued completion
  without a completed due (written by an older version) is sent as before.
- Dates are compared as instants, never as text. `null`, an empty string and
  `0001-01-01T00:00:00Z` are all "no date".
- A task with a repeat pattern passes the same check, and then its next dates are sent instead of
  `{ done: true }` (section 27.4).

---

## 8. Date display

This section says how a due date (or a completion time) is phrased. It applies to both apps; the
fixture block `dateDisplay` pins the exact strings for `en-US` and `en-GB`.

### 8.1 Inputs

- **Day difference** `diff`: the number of calendar days from today's local date to the local
  date of the value (negative for the past), computed on dates, never from a count of 24-hour
  blocks, so a day with a daylight-saving change is still one day.
- **Date only** as in section 1.2: local 23:59:59, or legacy 00:00:00. Any other time is a
  time of day.
- **Current year**: the year of today's local date. The year is shown only when the date's year
  is different.
- **Locale**: the system (region) locale on both apps. **Clock**: 12-hour or 24-hour. Android
  follows the system setting. Desktop takes the hour cycle of the system locale
  (`app.getSystemLocale()`) and has a Settings choice (System, 12-hour, 24-hour) for an OS custom
  format the web engine cannot see.

### 8.2 Strings

The text is built from parts, not from platform date formatters, so ICU on desktop and
`java.time` on Android give the same result. The English names, the per-locale patterns and the
words are in the fixture (`dateDisplay.names`, `.patterns`, `.words`). Spaces are plain U+0020.
September is "Sep". For `en-US` the order is month, day ("Oct 18"); for `en-GB` day, month
("18 Oct"). Clock: 24-hour is `HH:mm` ("09:05", "15:00"); 12-hour is `h:mm` plus a plain space
and the marker, `AM`/`PM` in `en-US` and `am`/`pm` in `en-GB` ("3:00 PM", "3:00 pm", "12:05
AM"). Other locales follow the same phrase structure with the platform's own order and
separators; only `en-US` and `en-GB` are pinned. The words ("Today", "Yesterday", "Tomorrow",
"{n} days ago") are the app's strings: the vectors pin their English, and a reader of another
language sees them from the app's catalog (section 28).

A **day phrase** is a short date (`dayMonth`, `dayMonthYear` when the year differs) or a weekday
date (`weekdayDayMonth`, `weekdayDayMonthYear`: "Sat 10 Oct", "Sat, Oct 10"). **Appending a
time**: when the value has a time of day, the text is the day phrase, a comma and a space, and
the time ("Fri, 15:00", "Oct 18, 3:00 PM"). A date-only value has no time part.

### 8.3 Contexts

| Context | Rule |
|---|---|
| `row` | `diff` of -7 or less: short date. -6 to -2: "{n} days ago". -1: "Yesterday". 0: "Today". 1: "Tomorrow". 2 to 6: the short weekday ("Fri"). 7 or more: short date. Then append the time, if any. |
| `row.inToday` | Like `row`, except a value dated today shows nothing when date only and just the time otherwise. |
| `row.inDayGroup` | The time only, if any, otherwise nothing. |
| `row.block` | A task's time block (section 16). The range is the start, an en dash (U+2013) without spaces, and the end, each in the user's clock ("15:00–15:30", "3:00 PM–3:30 PM"). A block today shows the range only. Otherwise the `row` day phrase without a time, a comma and a space, and the range ("Tomorrow, 15:00–15:30", "Fri, 15:00–15:30"). |
| `chip` | -1, 0 and 1: the word, a comma and the short date ("Today, 7 Oct", "Today, Oct 7", "Tomorrow, 1 Jan 2027"). Otherwise the weekday date ("Sat 10 Oct", "Sat, Oct 10"). Then append the time, if any ("Today, Oct 7, 3:00 PM", "Sat 10 Oct, 15:00"). In the middle of a sentence the word is in lower case ("Remind today, 7 Oct, 15:00"). |
| `header.day` | 0: "Today". 1: "Tomorrow". 2 to 6: weekday and day number ("Fri 9"). Otherwise the weekday date ("Mon 12 Oct", "Mon, Oct 12"). No time. |
| `header.full` | "Wednesday 7 October" or "Wednesday, October 7", with the year when it differs. |
| `logbook.group` | The group of a completion time. 0 or later: "Today". -1: "Yesterday". -6 to -2: the weekday date ("Mon 5 Oct"). -7 or older: the month and year ("September 2026"), always with the year. |
| `logbook.time` | The time of the completion in the user's clock. |
| `comment.day` | The day divider of a comment thread (section 9.5). 0 or later: "Today". -1: "Yesterday". Otherwise the weekday date ("Mon 5 Oct", "Tue 29 Dec 2026"), with the year when it differs. |

For the logbook and comment contexts the value is a moment that has happened (a completion, a
comment's creation) and is never date only. A value later than now (a clock that is a little
ahead) counts as today. A comment's time on its name line uses `logbook.time`.

### 8.4 Vectors

`dateDisplay.vectors` carry `now` and `due` as local wall-clock times in `zone` (without an
offset, as elsewhere in this document), `locale` (`en-US` or `en-GB`), `hour12`, `dateOnly`,
`context` and the expected text. They cover every context, both locales with both clocks, the
boundaries between the phrases, the year boundary in both directions and the days around daylight
saving changes in Pacific/Auckland and America/New_York. No vector uses a time inside a
transition hour.

---

## 9. Collaboration

Assignees and task comments for a household of a few people. Everything here is data Vikunja
2.4 already keeps; Vicu stores nothing of its own on the server. The fixture block
`collaboration` pins the rules that are data; the endpoints and the error answers below were
checked against a 2.4.0 server.

Not part of it, because the API has no such thing: presence or typing, an activity log ("Maya
completed ..."; `done_at` has no author), threaded replies, a file field on comments (a comment
points at task attachments instead, section 9.5), push delivery and a "household" object. Reactions
exist in the API and are left out on purpose.

### 9.1 Members and the shared rule

- The **members** of a project are the answer of `GET projects/{id}/users/search` with an empty
  `q`: the owner, the people it is shared with directly, the members of the teams it is shared
  with, and the people a parent project is shared with (sharing a project shares its subprojects;
  their own share lists stay empty).
- A project is **shared** when its members include someone whose user id is not yours. Sharing is
  the switch for what involves other people: assignees, the unread mark, mentions, "Notify me" and
  sharing's own lists appear only on tasks of shared projects. **Comments and their count are on
  every task**; on a project nobody else can see they are notes to yourself, visible to you alone.
  (The share lists alone are not enough: a subproject of a shared project has none of its own, and
  a team that holds only you shares nothing.)
- Apps keep the members with the project list, refresh them at most every 10 minutes and at once
  after a share change, keep the last answer while offline, and drop them on an account change.
  A project whose members are not known yet counts as not shared.
- **Your permission** on a project is its `max_permission` (`GET projects?expand=permissions`):
  0 read only, 1 read and write, 2 admin. An archived project counts as read only. Unknown counts
  as read and write.
- **A member's permission**, for the "Can view only" note: 2 for the owner of the project or of
  one of its parent projects; otherwise the highest permission among the direct shares
  (`GET projects/{id}/users`) and the team shares whose `members` include them
  (`GET projects/{id}/teams`) of the project and all its parent projects. Unknown (no share
  found) counts as read and write. Fixture: `collaboration.memberPermission`.

### 9.2 Who can do what

| Your permission | Assign | Comments | Share |
|---|---|---|---|
| 0, read only | the chip shows the assignees but does not open | read; no composer, "You can read comments in this project" instead | no |
| 1, read and write | yes | read, write, edit and delete your own | no |
| 2, admin | yes | as 1 | yes |

- Read-only members are listed in Assign but cannot be picked: disabled, with "Can view only".
  (The server would accept them; the rule keeps a task with someone who cannot act on it.)
- **Assign for a selection** (the selection's menu, "Assign"): offered only when every
  selected task is in a shared project where you may write. It lists the members of all those
  projects (usually one), ordered as in 9.3. A person assigned to every selected task is ticked,
  to some of them partly ticked. Picking a person who is not ticked, or partly ticked, assigns them
  to every selected task that lacks them; picking a ticked person removes them from all. Each
  change is the single task's assign or unassign (section 9.6 queues it offline). A read-only
  member stays disabled unless they are assigned to one of the tasks, so they can be removed.
- Only the author may edit or delete a comment. Apps show Edit and Delete on your own comments
  only; Edit only on a comment in the plain form (section 9.5).
- Comments on done tasks stay readable and writable.

### 9.3 People and names

- A user's **display name** is `name`, trimmed, when it is not empty; otherwise `username`.
- **Order**: wherever people are listed (assignee avatars and names, the Assign list, the
  "Visible to" line), you come first, then the others in the order the server returned them.
  Mention suggestions leave you out.
- **Name list**: display names joined with ", ", with "You" for yourself: "You, Maya".
- **Visible to**: "Visible to you" for one member, "Visible to you and Maya" for two, "Visible to
  you, Maya and Sam" for more ("and" before the last; "you" in lower case).
- **Accessible names**: the row's avatars "Assigned to you, Maya" (the name list with "you" in lower
  case); the open task's chip "Assigned: You, Maya", or "Assign" when nobody is assigned; the
  comment count "1 comment", "4 comments", with ", new" when unread ("2 comments, new").
- **Avatars**: `GET avatar/{username}?size=N`, cached per user for the session. It answers an image
  of any type (the default "initials" provider answers SVG) and a placeholder for an unknown user.
  Until it arrives, or when it fails, the app draws the first letter of the display name in upper
  case on a neutral fill. An avatar is decoration: it never carries meaning on its own.

### 9.4 Signals on tasks

- `assignees` is always on a task. `comment_count` and `is_unread` come only with
  `expand=comment_count&expand=is_unread` (the parameter is repeated; a comma-separated value is
  refused) and are left out of the answer when 0 and false. Apps add the two expands to the task
  list requests they make anyway, whether or not a project is shared, and send no extra request for
  them on a project nobody else can see.
- `is_unread` is raised for every member except the author when a comment is added (a mention
  raises it too; an assignment does not). `PUT tasks/{id}/read` clears it; it is idempotent. On a
  shared project apps call it when the comments of a task open and clear the flag locally at once.
  On any other project the flag is ignored and the call is not made.
- **Never put `assignees` in a task merge patch.** Assign is `POST tasks/{id}/assignees
  {"user_id": N}` (an already assigned user answers 400 with code 4021, which counts as done);
  unassign is `DELETE tasks/{id}/assignees/{userId}` (idempotent). Assigning someone also
  subscribes them to the task on the server.
- The row signals and their order are in `design-system-v1.md` section 4. A task without assignees
  or comments looks the same in a shared project and in a private one.
- Custom lists can select tasks by assignee, comments, shared project and recent change
  (section 3.3).

### 9.5 Comments

- **Reading**: `GET tasks/{id}/comments?order_by=desc&per_page=50&page=N`, shown oldest first:
  page 1 holds the newest 50 and older pages load when the thread is scrolled to the top. The
  thread opens scrolled to the end.
- **Writing**: `POST tasks/{id}/comments {"comment": html}`; edit with a merge patch
  `PATCH tasks/{id}/comments/{commentId} {"comment": html}`; `DELETE tasks/{id}/comments/{commentId}`.
  A comment is **edited** when its `updated` is at least one second after its `created` (the
  server stamps both on create, a few microseconds apart): the name line adds " · edited".
- **Day dividers** use the `comment.day` context of section 8 on `created`; the name line shows the
  `logbook.time` of `created`.
- **Mentions** notify only as an element. Vikunja's own editor and its Markdown import write
  `<mention-user data-id="{username}" data-label="{label}">@{username}</mention-user>` (the web
  editor leaves the element empty). Plain "@username" text notifies nobody. Apps write the element
  and never send Markdown.

**Comment HTML from text** (what the composer sends; fixture `collaboration.encode`):

1. Line breaks (`\r\n`, `\r`) become `\n`; spaces, tabs, no-break spaces and line breaks at the
   start and end of the whole text are removed. Empty text is not sent, unless the comment carries
   attachments (below).
2. A **mention** is an `@` at the start of the text or after a character that is not a letter, a
   digit or `_`, followed by the username of a member (compared without case) and then by the end
   of the text or a character that is not a letter, a digit or `_`. Members are tried longest
   username first; the first that fits wins. Letters are the Unicode letter categories, digits the
   decimal digits; characters are UTF-16 units. It becomes the element above with the member's own username in `data-id` and in the text,
   and the display name in `data-label`. Anything else that starts with `@` is text.
3. Text is escaped: `&` `&amp;`, `<` `&lt;`, `>` `&gt;`, `"` `&quot;` (attribute values the same).
4. The lines are joined with `<br>` and wrapped in one `<p>...</p>`.

**Text from comment HTML** (what the thread shows; fixture `collaboration.decode`):

- A `mention-user` element is a mention of its `data-id`, shown as "@" and the display name of the
  member with that username, else its `data-label`, else its text without the leading "@", else
  the `data-id`. Its content is not shown otherwise.
- `<br>` is a line break. The end of a `p`, `div`, `li`, `blockquote`, `pre` or `h1` to `h6` element
  is a line break when more text follows. Every other tag is dropped and its text kept (links
  below), except
  `script` and `style`, whose content is dropped. Character references are decoded (`&amp;`
  `&lt;` `&gt;` `&quot;` `&#39;` `&apos;` `&nbsp;` and numeric ones; any other stays as written). A
  line break character inside text is a space. A `<` that does not start a tag, a comment or a
  declaration (`<` followed by a letter, `/`, or `!`) is text.
- A pending line break from the end of a block is written once, before the next text, mention or
  `<br>`, however many blocks ended, and only when something was written before it. Text made only
  of whitespace while a line break is pending (the indentation between blocks) is dropped.
- Spaces, tabs, no-break spaces and line breaks at the start and end are removed. Plain
  "@username" text stays text.
- **Links** (rendyhd/Vicu#79). An `a` that is not an attachment (below) is a link when its `href`
  qualifies the way a Markdown link destination does (description format, "Markdown input", inline
  rule 4: trimmed, `http://` or `https://` followed by at least one character, or `mailto:` followed
  by at least one character, case-insensitive, with no whitespace or control character). It is a
  segment of its own with `link` (the trimmed `href`) and `text`: the element's text read as above
  with every tag inside it dropped (`br` and block ends included, `script` and `style` content
  dropped), line break characters as spaces, trimmed; the `href` when that is empty. Like a mention
  it takes a pending line break before it. Any other `a` is dropped and its text kept. Other
  attributes (`target`, `rel`, `title`) are not read.
- **Bare addresses**. In each text segment, after everything above, an `http://` or `https://`
  address at the start of the segment or after whitespace or `(` is a link segment whose `link` and
  `text` are the address. It is found as in Markdown input inline rule 6: it runs to whitespace or
  `<`, trailing `.,:;!?'"*_~` and a `)` with no `(` to match are removed, repeatedly, and something
  must follow `//`. Text inside a link segment is never read this way. A bare address keeps the
  comment plain (it is text), and the editor gets it as written.
- A comment is in the **plain form** when its only elements are `p`, `br` and `mention-user`. Only
  those can be edited in Vicu: the editor gets the text with each mention as "@" + `data-id`, and
  saving encodes it again as above. Other comments (rich text from Vikunja's web editor, links
  among them) are shown as text and links and can be deleted, not edited, so no formatting is lost.
- **Showing a link**: in the accent colour and underlined, so it reads as a link without the colour;
  a click or tap opens it in the system's browser or mail app (Vicu web: a new tab), never inside
  the app and never with the app's sign-in. A screen reader reads it as a link. What the composer
  writes is unchanged: an address typed in a comment is sent as text and shown as a bare address.

**Attachments in a comment** (fixture `collaboration.attachments`). The API has no file field on a
comment. A file in a comment is a task attachment that the comment's HTML points at, the way
Vikunja's web editor inserts an image, so it is also listed in the task's attachments.

- **Address**: `{server}/api/v1/tasks/{task}/attachments/{attachment}`, with `{server}` the address
  the app signed in with, without a trailing `/`. It says `v1` on purpose: the web app of Vikunja
  2.4 only recognises an image whose address starts with its own API address, which ends in
  `/api/v1`; later versions accept `v1` and `v2`. Every version also compares the server address, so
  a browser that reaches the server at another address than the app did shows the image as broken.
- **Writing**: the file is uploaded first (`POST tasks/{id}/attachments`), which needs a connection
  and a task the server knows; the comment is then queued like any other (section 9.6). The comment
  is the paragraph from the steps above, left out when there is no text, followed by one element per
  attachment in the order they were added: `<img src="{address}" alt="{file name}">` when the server
  reports the type as `image/png`, `image/jpeg`, `image/gif` or `image/webp` (without case, and
  without parameters such as `; charset=binary`), which every browser can show, and
  `<p><a href="{address}">{file name}</a></p>` for anything else. Values are escaped as in step 3.
  Vikunja's web app shows such a link as a plain link, which answers 401 in a browser because it
  carries no sign-in; there the file is reached through the task's attachments.
- **Reading**: an `img` (its `data-src`, else its `src`; the web editor can store either) or an `a`
  (its `href`) is an attachment when the address ends in `/tasks/{task}/attachments/{attachment}`, a
  query or fragment aside, and `{task}` is the task the comment belongs to. The rest of the address
  is not used: apps fetch by id, from their own server with their own sign-in. Any other `img` is
  dropped and any other `a` is a link or its text, as above, and nothing else in a comment is ever
  fetched, so a comment cannot send the token elsewhere or learn who read it.
- **Segments**: an attachment is a segment in reading order, with its `attachment` id, `image` (true
  for an `img`), `url` as written, and `name`: the `alt`, else the `title`, of an `img`, or the text
  of an `a`, trimmed; it can be empty. Text next to an attachment loses the spaces and line breaks
  on that side.
- **Plain form**: attachments keep a comment plain as long as no text or mention comes after one
  and no other element is in it. The editor gets the text alone, and saving encodes that text
  followed by the same attachments (same element, address and name). The text may then be empty.
- **Showing**: an `img` attachment shows inline from the server's preview
  (`GET tasks/{id}/attachments/{attachment}` with a `preview_size`), and opening it shows the
  original. An `a` attachment, or an image that cannot be loaded, shows its name and size with Open
  and Save, and Share on a phone. The task's attachment list gives the real name, type and size when
  it holds the attachment. An attachment missing from a list the server has just answered shows "No
  longer available" under its name.
- **Deleting**: deleting a comment leaves its files on the task, and the delete question says so.
  Deleting a file leaves the comment.

**Mention suggestions** (fixture `collaboration.mention`): while the text before the caret ends
with an `@` that is at the start or after whitespace, followed by zero or more characters that are
not whitespace and not `@`, those characters are the query. Suggestions are the members other than
you whose username, display name or a word of the display name starts with the query (without
case), in member order. Picking one replaces the `@` and the query with `@{username} ` (one
space), and the caret moves after the space.

### 9.6 Offline

- Assign, unassign, a new comment, an edited comment and a deleted comment are queued like label
  changes when the server cannot be reached or the task has changes waiting, with a new entity
  type `comment`. They replay in order with the task's other changes, after the task's own create.
- Folding: assigning and then unassigning the same user (or the reverse) before the queue is sent
  cancels both; an edit of a comment that is still waiting to be created goes into the create; a
  delete of such a comment removes the create; two edits of one comment keep the last text; a
  delete after an edit replaces the edit.
- A comment written offline has a negative temp id until its create replays and appears in the
  thread at once with "Waiting to sync" in place of its time.
- Replay answers: an assign answered 400 with code 4021 (already assigned) is done; an unassign
  is idempotent; a comment delete answered 404 is done; a 403 on any of these moves the action to
  the failed log (the user may no longer write to the project) instead of stopping the queue, and
  so does a 401 to a token that still works (section 9.7); a 404 on a comment create or edit moves
  it to the failed log.
- Subscriptions and "mark read" are not queued: a subscription change needs the server's answer,
  and a read that does not reach the server is simply repeated the next time the comments open.

### 9.7 Notify me and sharing

- "Notify me" exists only on shared projects, and is the task subscription: `task.subscription`
  (present only on a single-task read, `GET tasks/{id}`) is on when it is not null. `POST subscriptions/task/{id}` turns it on (412
  with code 12002 means already on, which counts as done); `DELETE subscriptions/task/{id}` turns
  it off. Apps toggle it optimistically and put it back with a message when the server refuses.
- Sharing (admins only): find the person with `GET users?q={username}`, which matches a username
  exactly (names and emails match only people who made themselves discoverable); share with
  `POST projects/{id}/users {"username", "permission"}` (default 1; 409 code 7002: already has
  access; 404 code 1005: no such user); change with `PUT projects/{id}/users/{username}
  {"permission"}`; remove with `DELETE projects/{id}/users/{username}`. The owner cannot be added.
  Team shares are listed read only and are managed in Vikunja. A change refreshes the project's
  members at once; when a project stops being shared, its Assign chips, assignee avatars and unread
  marks go. Its comments stay, and an open comments pane or screen stays open.
- **API tokens.** Vikunja does not offer API tokens the `subscriptions` route group, so with a
  token every Notify me call answers 401: apps signed in with an API token do not offer Notify me.
  A token can also lack a route group this section uses (`tasks_comments`, `tasks_assignees`,
  `projects_users`, `projects_teams`), and the server answers that with 401 as well (checked on
  2.4.0). A 401 means the session ended only when the same token is also refused
  `GET projects?per_page=1` (the project list every app reads); otherwise it refuses that one
  request. The app stays signed in and says that the token lacks the permission (and that signing
  in with a password avoids it), and a queued action refused that way goes to the failed log.

### 9.8 Vectors

`collaboration.shared` gives `me` and the member ids. `memberPermission` gives a project tree
(`id`, `parent`, `owner`), the direct shares and team shares per project id, and the project and
user asked about; `null` means unknown. `names` gives `me`, the people in server order and the
expected name list, "Visible to" line and the two accessible names. `countLabel` gives a count,
the unread flag and the text. `encode` gives the text, the members and the HTML. `decode` gives the
HTML, the members and the expected `segments` (`{"text"}` and `{"mention", "label"}`, adjacent
text merged), the `plain` flag and, for plain comments, the `editText`. `mention` gives the text,
the caret (a UTF-16 offset), `me`, the members, the expected `query` (or `null`), the suggested
usernames and, when `pick` is set, the text and caret after picking that username. `edited` gives
`created`, `updated` (UTC instants) and the flag.

---

## 10. Hidden tasks

Vicu keeps the data that must reach every device in ordinary Vikunja tasks that both apps hide
("hidden tasks", "carriers"): the custom-list carrier (section 3), routine carriers and archive
parts (section 6), the preferences carrier (section 11) and the Pro ledger and its archive parts
(section 21.7). These rules hold for every kind.

### 10.1 Marker and hiding

- The marker is `<!-- vicu-<kind>:v<N>:<payload> -->` in the task description. `<kind>` is
  lowercase letters, digits and hyphens, optionally followed by a colon-separated sub-kind
  (`routine:archive`). `<payload>` is UTF-8 JSON in base64url without padding.
- A task is **hidden** when its description matches `<!--[ \t\r\n]*vicu-[a-z0-9-]+:` (case
  sensitive; only those four whitespace characters), whatever the kind, known or not. That lets a
  later version add a kind without older versions showing it. The title never decides.
- Every list, count, badge, search and widget leaves hidden tasks out by this test, never by
  `done` alone: a hidden task someone reopened in Vikunja's web UI stays hidden.

### 10.2 Shape

- A hidden task is created **done**, in one request, with the null due date, no repeat, no
  reminders, no labels and no assignees, and is never positioned in a list view.
- Every write sends `done: true`, `due_date: "0001-01-01T00:00:00Z"`, `repeat_after: 0`,
  `repeat_mode: 0` and `reminders: []` again, so an edit made in the web UI is undone.
- A **reopened** hidden task is still the same carrier: apps keep using it and the next write marks
  it done again.

### 10.3 Ownership

- A hidden task belongs to the user who created it (`created_by.id`, set by the server; a task
  created over an API token belongs to the token's user). An app reads, merges, writes and deletes
  only its signed-in user's hidden tasks. Other users' hidden tasks stay hidden and are otherwise
  ignored, so a shared project never mixes two people's data.
- One exception: a routine its owner shared (section 6.9) is read, merged and written by the
  people of its project, and the archive parts they wrote for it stay with the routine.
- Until the app knows its user id (`GET user`), it does not discover carriers.

### 10.4 Placement and discovery

- New carriers go in the Inbox project (section 11.4). Discovery covers every project.
- Apps remember carrier ids per server and kind and fetch them by id, done or not. They search
  `GET tasks?q=<kind search>` (no `done` filter) at most once a minute and whenever no id is
  known, and list all done tasks when a remembered id answers 404 or 403 and once a day. A task
  found is a carrier when its description has that kind's marker and the user created it.
- A search the server answers with an error other than 401 finds nothing new: what the last
  listing of all done tasks found stands until the next one. (Vikunja on a ParadeDB `pg_search`
  extension older than its library answers every search with 500 while plain listings work.) A
  read that needs every carrier or archive part at once lists all done tasks instead. A search
  that gets no answer, or a 401, is still a failure.
- Vikunja 2.4 leaves tasks of archived projects out of every list and search (a remembered id is
  still fetched) and refuses writes there with 412. A carrier in an archived project is
  therefore read only, and a device that does not remember it creates a new one.

### 10.5 Duplicates

- Every own carrier of a kind is read and merged into the local copy; the one with the lowest id
  is written.
- After a successful write, each other own carrier is fetched again and deleted when
  `prune(merge(kept, extra))` equals `kept` (section 10.6), so it holds nothing the kept one lacks.
  A malformed carrier or one with a higher version is never deleted.

### 10.6 Revisions and tombstones

- Documents made of records stamp each record with a revision
  `{ "wall_time_ms", "counter", "device_id" }`, compared in that order (`device_id` as a string);
  the newer record wins a merge.
- A record with `"value": null` is a tombstone (a deletion, or a reset to the default). Before
  writing and before comparing a merge result with the server's copy, apps drop every tombstone
  whose `wall_time_ms` is earlier than now minus 90 days (7,776,000,000 ms). A device offline for
  longer may bring a deleted record back; that is accepted so documents stop growing.

### 10.7 Versions and damage

- A carrier whose marker version or payload `version` is higher than the app knows makes that
  kind read only with "update required"; it is never written or deleted.
- A write that needs the server's copy and cannot read it (a higher version, or malformed) is not
  sent.
- A malformed carrier is ignored and reported; the valid ones are still used.

### 10.8 Unknown data and size

- Fields an app does not know are kept at every level of every payload (documents, records,
  values, filters, routine definitions, slots, occurrences, archive parts) and written back
  unchanged. A merged record keeps the winning side's unknown fields. Unknown fields at the top
  level of a document are the union of both sides; for a field on both sides the server copy's
  value is kept.
- The decoded JSON stays within 384 KiB when written; 512 KiB is the most an app accepts.

### 10.9 Vectors

`hiddenTasks.markers` gives a title, a description and whether the task is hidden.
`hiddenTasks.ownership` gives the signed-in user id (`null`: not known yet), carriers with
`createdBy`, the ids used and the id written. `hiddenTasks.tombstones` gives `nowMs`, records with
`wallTimeMs` and whether they hold a value, and the ids kept.

---

## 11. Synced preferences

Settings that change what a list shows or how input is read are the same on every device of an
account. They live in one carrier per account.

### 11.1 Carrier

- Title `Vicu preferences (sync metadata — do not delete)`, marker `vicu-prefs:v1`, search text
  `vicu-prefs`. Section 10 applies.
- It is created, in the Inbox project, only once the document holds an entry: a device that never
  changed a synced setting never creates one.

### 11.2 Document

```json
{
  "version": 1,
  "entries": {
    "task_order": {
      "value": "due_date_first",
      "revision": { "wall_time_ms": 1792000000000, "counter": 0, "device_id": "4f1c" }
    },
    "task_order.project.7": {
      "value": null,
      "revision": { "wall_time_ms": 1792000900000, "counter": 1, "device_id": "9a07" }
    }
  }
}
```

- `value` is any JSON value; `null` means "the default" (a reset reaches every device).
- **Merge** `merge(local, server)`: the union of keys; for a key on both sides the newer revision
  wins (section 10.6), and equal revisions keep the server's entry. Tombstones are pruned as in
  10.6.
- **Defaults are never written.** A key without an entry uses its default; only a choice the user
  makes writes an entry, so a new device cannot overwrite anyone's settings with its defaults.
- **Unknown keys and values are kept.** A key this version does not know is kept and not used. A
  value it cannot use (wrong type, or a value a newer app added) reads as the default and is kept
  unchanged.
- Per-project keys are `<setting>.project.<id>`. They stay when the project is deleted.

### 11.3 Registry

A key is added here, in both repos, in the release that starts writing it.

| Key | Value | Default |
|---|---|---|
| `inbox_project_id` | the Inbox project id, a whole number above 0 | none: the app asks during setup |
| `task_order` | a task order key (section 12.1) | `due_date_first` |
| `task_order.project.<id>` | a task order key, or `null` | follows the parent project, then `task_order` (section 12.3) |
| `projects.show_done` | `true`: every project ends with its Completed row; or `null`. Any other value acts as the default and is kept; section 12.6 | no Completed row |
| `anytime.exclude_dated` | `true`: Anytime (view, Quick View, widgets, Ask) leaves out tasks that have a due date; or `null`. Any other value acts as the default and is kept | tasks with or without a due date |
| `place.<placeId>` | a saved place's name, `{"name": "Home"}`, or `null` (deleted); section 11.7 | none |
| `location_reminder.<taskId>` | a task's location reminder, `{"place", "trigger", "radius_m"}`, or `null`; section 11.7 | none |
| `routine_reminders.<routineId>` | `"off"`: no reminders of that shared routine on this account; or `null`. Any other value acts as the default and is kept; section 6.9 | on: the routine's own reminder settings |
| `routine_hidden.<routineId>` | `true`: that shared routine is hidden on this account; or `null`. Any other value acts as the default and is kept; section 6.9 | shown |
| `category.<categoryId>` | a project category, `{"name", "order"}`, or `null` (deleted); section 13 | none |
| `category.project.<projectId>` | the id of the category a top-level project is in, or `null`; section 13 | no category |
| `project_icon.<projectId>` | `"none"`: the project is drawn without its folder icon and its name starts where the icon would be; or `null`. Any other value acts as the default and is kept | the folder |
| `template.<id>` | a task template, or `null` (removed); section 18 | none |
| `subtask_order.<taskId>` | version 1 of a task's subtask order: subtask ids in order, or `null`. Read until the next move, never written again; section 19.1 | the positions |
| `subtask_done.<taskId>` | `"end"`: done subtasks after the open ones; `"hide"`: done subtasks hidden behind a line; or `null`. Any other value acts as the default and is kept; section 19.2 | in their place |
| `event.<id>` | one of your Events (`title`, `start`, `time`, `minutes`, `repeat`, `until`, `skips`, `busy`), or `null` (deleted); section 20.3 | none |
| `week_start` | `"sunday"` or `"saturday"`: the day weeks start on, or `null`. Any other value acts as the default and is kept; section 2.1 | `"monday"` |
| `weekly_review.last` | the local date the last weekly review was finished, `"YYYY-MM-DD"`; section 14.7 | never done |
| `planner.default_length` | the length of a new block in minutes: 15, 30, 45, 60, 75 or 90. Any other value acts as the default and is kept; section 16.2 | 30 |
| `planner.hours` | the work hours, `["HH:mm", "HH:mm"]` in 24-hour local time, the start before the end. Any other value acts as the default and is kept; section 16.6 | `["08:00", "18:00"]` |
| `pro.area` | Pro's area: an array of project category ids, `"work"` (the work projects, section 22.8), or `null`; section 21.1 | every project |
| `project_mode.<projectId>` | `"sequential"` or `"single"`, or `null`. Any other value acts as the default and is kept; section 21.2 | parallel |
| `project_status.<projectId>` | `"on_hold"`, or `null`; section 21.2 | active |
| `label_status.<labelId>` | `"on_hold"`, or `null`; section 21.2 | active |
| `label_kind.<labelId>` | `"person"` (section 21.5), `"group"` (section 21.16) or `"private"` (section 21.21), or `null` | a label |
| `project_plan.<projectId>` | `{"start", "end", "group"?, "closed"?, "from"?}`, or `null`. A value without both days in order is no plan and is kept; section 21.20 | a project |
| `repeat_rule.<taskId>` | `{"until"?, "count"?, "catch_up"?}`, or `null`; section 21.13 | no end |
| `repeat_pattern.<taskId>` | the set days a task repeats on (`weekly`, `monthly-date`, `monthly-weekday`, `monthly-working`), or `null`; section 27 | Vikunja's own repeat |
| `work.label` | the id of the work label, a whole number above 0, or `null`. Any other value acts as the default and is kept; section 22.1 | no work label |
| `work.project.<projectId>` | `true` (work) or `false` (not work), or `null`. Any other value acts as the default and is kept; section 22.1 | follows the parent project, then not work (section 22.2) |
| `standalone.project.<projectId>` | `true` (standalone list) or `false` (normal), or `null`. Any other value acts as the default and is kept; section 25.1 | follows the parent project, then normal (section 25.2) |
| `when.times` | the times of day, `[{"name", "time"}]`, or `null`. Any other value acts as the default and is kept; section 23.1 | Morning 09:00, Noon 12:00, Afternoon 15:00, Evening 18:00 |
| `when.days` | the When pickers' day choices, an array of choice ids, or `null`. Any other value acts as the default and is kept; section 23.2 | `["today", "this_evening", "tomorrow", "this_weekend", "next_week"]` |
| `when.move_by` | the When pickers' Move by steps, an array of step ids, or `null`. Any other value acts as the default and is kept; section 23.3 | `["1d", "2d", "1w", "1m"]` |
| `label_order` | a label order key (section 26.1): `"title_desc"`, `"newest"`, `"oldest"`, `"manual"`, or `null`. Any other value acts as the default and is kept | `"title"` (A to Z) |
| `label_order.manual` | an array of distinct positive whole label ids in manual display order, or `null`; section 26.1 | empty (A to Z) |

### 11.4 The Inbox

- The Inbox project is a synced entry. A device without an entry asks during setup and writes
  the answer. Vikunja's `default_project_id` (`GET user`) may be the preselected answer; apps never
  write Vikunja's user settings.
- At setup, after sign-in, apps read the preferences carrier before asking for the Inbox, so the
  synced Inbox is preselected.
- An Inbox that does not exist or cannot be read any more is asked for again.

### 11.5 Making an existing setting sync

When a release starts syncing a setting that apps already kept on the device, each device, after
its first successful read of the carrier, writes its local value as an entry only when the value
differs from the default and the carrier has no entry for the key (a `null` entry counts as an
entry). If two devices do this at once, the later write wins. For the Inbox, which has no
default, the first device to update decides for every device of the account.

### 11.6 Vectors

`syncedPrefs.merge` gives `local`, `server` and the merged document. `syncedPrefs.read` gives
entries, a key and the value an app uses. `syncedPrefs.move` gives a key, the local value, the
carrier's entry (absent when not given) and whether the device writes.

### 11.7 Places and location reminders

A task can remind the user when they arrive at or leave a place they saved on a phone. The place's
**name** and the reminder sync; where the place is never does.

- `place.<placeId>`: `{"name": "<name>"}`. `<placeId>` is 1 to 64 letters, digits, `-` and `_`
  (phones use a random UUID). The name is the user's own text, not blank after trimming. `null`
  deletes the place.
- `location_reminder.<taskId>`: `{"place": "<placeId>", "trigger": "arrive" | "leave", "radius_m":
  <whole number 100 to 1000>}`, at most one per task. `<taskId>` is the server's task id, a whole
  number above 0: a key is never written for a task created offline (a temporary id); the phone
  holds that reminder until the task has its server id. `null` means the task has no location
  reminder.
- A value that does not have that shape reads as none and is kept unchanged (section 11.2), so a
  later version can add fields.
- **Positions stay on the phone.** Each phone keeps the latitude, longitude and address of the
  places it located, by place id; they are never sent anywhere. A phone that has a place's name but
  not its position shows it as not set on that phone and lets the user locate it there.
- **Only phones remind.** A phone watches a reminder when it knows the place's position, and
  notifies once on arriving or leaving (no notification for being there already when the reminder
  is set). Desktop shows and sets reminders at synced places but never creates a place.
- A reminder ends with `null`: when it fires, when the task is completed, deleted or no longer on
  the server, when the user removes it, and for every reminder at a place that is deleted.
- A reminder at a spot that is not a saved place (a searched address, the current position) stays
  on the phone that set it and is not synced.

---

## 12. Task order

How the tasks of a project are ordered in the project screen and its sections, the Inbox, and the
widgets that show a project or the Inbox. Today, Upcoming, Anytime, a label's list, Flagged and
custom lists follow the same order as far as their own sort leaves it open (section 12.7).

### 12.1 Orders

| Key | Order |
|---|---|
| `due_date_first` (default) | Dated tasks first by due date, then the undated ones in manual order |
| `due_date_priority` | Dated tasks first by due date, then the undated ones; within each, the highest priority first |
| `manual` | Every task in manual order (the position in the project's list view) |
| `priority` | The highest priority first, then as `due_date_first` |
| `title` | By title |
| `newest` | The most recently created first |
| `oldest` | The longest-standing first |

A value an app does not know acts as `due_date_first`.

### 12.2 Comparing tasks

- A task is **dated** when it has a due date that is not the null date. Due and created dates are
  compared as parsed instants, never as strings. A missing or unreadable created date comes last
  in both `newest` and `oldest`.
- Titles are compared lowercased (Unicode lowercase without locale rules), by UTF-16 code units.
- Priorities run 0 (unset) to 5; higher comes first.
- A missing position counts as 0.
- Every order ends with the position (lower first) and then the task id (lower first), so equal
  rows land in the same place on every device.

| Order | Keys, in turn |
|---|---|
| `due_date_first` | dated first; due date; position; id |
| `due_date_priority` | dated first; due date; priority; position; id |
| `manual` | position; id |
| `priority` | priority; dated first; due date; position; id |
| `title` | title; position; id |
| `newest` | created, newest first; position; id |
| `oldest` | created, oldest first; position; id |

### 12.3 Which order a project uses

Its own entry (`task_order.project.<id>`), else the entry of its nearest ancestor that has one
(walking `parent_project_id`; a cycle ends the walk), else `task_order`, else `due_date_first`.
A `null` entry is no entry; any other value is an entry, and one an app cannot use (a newer
order, or not a string) acts as `due_date_first` (section 12.1). The Inbox uses the order of the
Inbox project.

### 12.4 Dragging

A row can only go where the order would leave it:

- In `manual` every row trades places with every other.
- In `due_date_first` a row trades places with the rows that have the same due date (the same
  instant), and the undated rows with each other. It never passes a row with another due date: 09:00
  and 10:00 on one day stay in time order, and a date-only task does not mix with the timed ones.
- In the other orders no row can be dragged.

The rows a row trades places with are next to each other in the list. A drop gives the moved task a
position between its new neighbours **among those rows**; the positions of the other rows say nothing
about where it goes. When there is no room between the two, those rows alone are spread out again.
The Move up and Move down actions follow the same rules. A drop on a place the order does not allow
changes nothing.

### 12.5 Vectors

`taskOrder.tasks` gives tasks (`id`, `title`, `due` as a UTC instant, the null date or `null`,
`priority`, `position` (absent: 0), `created` as a UTC instant or `null`). `taskOrder.sort` gives an
order and the expected ids. `taskOrder.resolve` gives parents, entries and, per project, the order
used. `taskOrder.drag` gives an order and its `groups`: the rows that trade places with each other,
as listed (a row with none to trade with is left out). `taskOrder.drop` gives an order, the task to
`move`, the task whose place it takes (`over`) and the ids as listed afterwards, sorted again by the
new positions, or `null` when the drop is refused. `taskOrder.gathered` has the vectors of section
12.7.

### 12.6 Completed tasks in a project

While `projects.show_done` is `true` (Settings, Projects: "Show completed tasks") — or on any standalone list regardless of that setting (section 25.4) — a project's list, the Inbox included, ends with a folded row when it has at least one completed task to show: "Completed" and how many done tasks the project and its active descendant sections have (hidden metadata tasks and completed subtasks of uncompleted parents excluded). When that count is 0, the Completed row is hidden. Completed subtasks whose parent (or any ancestor) is still uncompleted — including a parent still held in the open list above after completion on the current screen — are excluded from the Completed row, its count, and "Uncheck all", because they remain accessible under their open parent above. A done subtask whose ancestors are all completed is a row of its own, not nested under its parent, so the rows add up to the count. Opened, it lists them by completion, newest first (`done_at`, then the higher id), 20 at a time with "Show more"; each row is struck through, shows the day it was completed as the Logbook groups it (`logbook.group`, section 8.3), and names its section when it belongs to a subproject. Ticking a row reopens the task, as anywhere else. When the count is above 0, an "Uncheck all" action is offered (on the Completed row and in the project menu) to reopen every rolled-up done task eligible for the Completed row after confirmation. The row follows the Work and Personal mode as the Logbook does (section 22), and not a project's label filter (section 17.2). Whether it is open is per device and forgotten when the project is left. Smart lists, labels, custom lists and widgets do not have it.

### 12.7 Lists that gather tasks from projects

Today, Upcoming, Anytime, a label's list, Flagged (section 21.4), custom lists and the widgets that
show one of them take their tasks from projects. What such a list does not sort itself, it shows in
the project's order, and a drag there changes the project's order.

**The order.** A list sorts by its own keys first:

| List | Its own keys |
|---|---|
| Today (the Overdue and the Today section), Upcoming (each day) | The due date, earliest first; a task without one (on Today for its time block) comes last |
| Anytime, a label's list, Flagged | None |
| A custom list | Its sort (section 3.6) |

Tasks that tie on every one of those keys are ordered by project (the title compared as in section
12.2, then the project id), and within one project by that project's order (section 12.3) with all its
keys. A list that puts each project under a header does the same inside each header.

In a custom list the key `position` orders by project in that same way first, because a position only
means something within its project, and then by the position. The keys after it are not used, and tasks
of one project are in `manual` order there (`desc`: the other way round), whatever the project's own
order is.

**Dragging.** Two rows trade places when they are open tasks of the same project, tie on every one of
the list's own keys, and the project's order lets them (section 12.4). So on Today and Upcoming a task
moves among the tasks of its project with the same due date, in a project in `manual` or
`due_date_first` order. In a custom list sorted by `position`, the tasks of one project that tie on the
keys before it trade places, when the direction is `asc`; with `desc` none do. A drop never changes a
task's date, section or project. Move up and Move down follow the same rules.

**The drop** gives the task a new place in its project's own list: every open task of the project, also
those the list on screen does not show, by position and then id. Only the tasks it can trade places with
by the project's order count there (in a list sorted by `position`: every one), and on screen only the
rows it trades places with: a row of another day above it says nothing about its place. It passes no
more tasks than it has to:

- Coming from further down, it goes directly before the row that is now below it.
- Coming from further up, it goes directly after the row that is now above it.
- When it already lies between the two, nothing is written.

Its new position is halfway between its new neighbours in that list, half of the first position at the
top, and 65536 past the last one at the end. When the neighbours are less than 1 apart there is no room:
all the tasks that count are spread out again 65536 apart, from 65536, and those whose position changes
are written, the moved task last.

**Reading positions.** A task's position is only stated by its project's list view. An app reads it there
for the projects that have tasks a position tells apart, and again when a list is refreshed by hand; a
task whose position is not known yet counts as 0.

The Plan screen, the guided sessions, the Logbook, search and the desktop's Quick View keep their own
order.

`taskOrder.gathered` gives `projects` (`id`, `title`, `order`) and `tasks` (as `taskOrder.tasks`, with
their `project`). `lists` gives a list's own keys (`sort`, as in a custom list's filter; empty for none),
the ids as listed, and `groups`: the rows that trade places with each other (a row with none is left
out). `drops` gives the keys, the ids on screen (`shown`; absent: every task), the task to `move`, the
task whose place it takes (`over`), and either `null` when the drop is refused, or `listed` (the ids on
screen afterwards) and `writes` (the positions written, by task id).

---

## 13. Project categories

A user can group the top-level projects of the project list under named headers, such as "Work"
and "Home". Categories are optional: without one, the list is exactly as it is without this
section. They belong to the user and sync through the preferences carrier (section 11), so every
device of the account shows the same groups, and two people who share a project can each file it
in a category of their own. Vikunja knows nothing of them.

### 13.1 Keys

- `category.<categoryId>`: `{"name": "<name>", "order": <number>}`, or `null` (deleted).
  `<categoryId>` is 1 to 64 letters, digits, `-` and `_`, and never `project` (apps use a random
  UUID). The name is the user's own text, not blank after trimming; apps trim it before writing.
  `order` is any number, whole or not, negative or not (section 13.4 says how apps choose it).
- `category.project.<projectId>`: the `<categoryId>` of the category a top-level project is in, or
  `null` (no category). `<projectId>` is the server's project id, a whole number above 0.
- A value that does not have that shape reads as none and is kept unchanged (section 11.2). Other
  fields of a category are allowed and kept whenever an app writes it again (section 10.8).
- There is one key per category and one per project, so two devices that change different
  categories or projects never undo each other's change. Entries are small: the carrier's size
  limit (section 10.8) leaves room for thousands.

### 13.2 Top-level projects

- The project list holds every project that is not archived and is not the Inbox (the Inbox has its
  own place above it). A listed project is **top-level** when its parent is 0 or is not a listed
  project: archived, the Inbox, or not visible to the user. Every other listed project is a
  subproject and stays below its parent.
- A top-level project is in the category its own entry names when that category is usable: its
  `category.<categoryId>` entry has the shape of section 13.1. An entry that names no usable
  category (deleted, never there, or written in a shape this app cannot use) means no category.
- Only top-level projects use their entry, and nothing is inherited from a parent. The entries of
  subprojects, archived projects, the Inbox and deleted projects are kept and not used. A project
  that becomes top-level (moved out of its parent, or its parent archived) is in the category of
  its own entry, or in none.
- Projects caught in a loop of parents (a project below itself, or A below B below A), which the
  server should never allow, have no category and are not covered by the vectors.

### 13.3 Layout

- First come the top-level projects without a category, with no header. Then each usable category
  follows as a group: its header, then its top-level projects. Each project is followed by its
  subprojects, as without categories.
- Categories are ordered by `order` (lower first), then by name lowercased (as titles in section
  12.2), then by id (UTF-16 code units).
- Within a group, top-level projects are ordered by position (lower first; a missing position
  counts as 0), then by id (lower first), as without categories.
- A category without projects still shows its header, so a project can be moved into it.
- A header is only a heading: it has no list of its own. It can be collapsed to hide its projects.
  Which headers are collapsed is kept per device and never synced.
- The groups show in the project list of the drawer and the sidebar and in the project lists of
  Settings. A project picker may show the same headers in the same order. Every other list (smart
  lists, Anytime, Review, search, widgets, custom lists) keeps its own order and shows no
  categories.

### 13.4 Changes

Positions stay Vikunja's: a category only decides which group a top-level project is in, and its
position decides where it goes in that group. The **order step** is 65,536.

- **New category**: it goes last, with the highest order of the usable categories plus the step
  (just the step when there is none).
- **Moving a category**: it gets an order between its new neighbours: the first one's order minus
  the step at the start, the last one's plus the step at the end, otherwise the middle of the two.
  When those two neighbours are less than 1 apart, every usable category gets a new order instead:
  the n-th in the new display order (counting from 1) gets n times the step. Only categories whose
  order changes are written, and a category moved to where it already is writes nothing.
- **Renaming**: writes the category with the new name, trimmed. Its order and other fields stay.
- **Deleting**: writes `null` to the category and to every `category.project.<id>` that names it,
  whatever project that is (a subproject, an archived or a deleted one too). Its projects stay,
  without a category. Deleting a category never deletes a project.
- **Moving a project to a category** (or to none) from a menu writes its `category.project.<id>`
  (`null` for none) and nothing else: the project lands where its position puts it in that group.
  Dragging a top-level project, or a subproject out to the top level, past a header writes the
  same entry, and its position moves between its new neighbours in that group (in an empty group,
  after every top-level project). Nothing is written for a project that is already in that
  category.
- **Add category above** a top-level project (as a slide deck adds a section): the new category
  starts at that project. It is placed as a moved category would be: right after the project's own
  category, or before every category when the project has none (just the step when there is no
  other category). The project and every project after it in its group move into the new
  category. Apps do not offer it on the first project of a category, where it would only leave
  that category empty. On the first project without a category it moves all of those projects.

### 13.5 Vectors

`projectCategories.read` gives entries, a key and the value an app uses (`null`: none), as
`syncedPrefs.read` does. `projectCategories.layout` and the `split` changes run on
`projectCategories.projects` (`id`, `parent`, `position` (absent: 0), `archived` (absent: false);
`title` is only for the reader) with `inboxProjectId`. Each layout vector gives entries and the
groups in display order: a `category` (`null` for the projects without one, always first, even
when empty) and its top-level project ids. `projectCategories.changes` gives entries, an `action`
and every entry the app writes (`expectWrites`; a key that is not listed is not written). The
actions are `new` (`id`, `name`), `move` (`category`, `to`: its index in the new display order),
`rename` (`category`, `name`), `delete` (`category`), `assign` (`project`, `category`: a move from
a menu) and `split` (`project`, `id`, `name`: Add category above).

---

## 14. Guided organizing

Guided sessions take the person through their tasks one decision at a time. The app chooses what
needs a decision, shows one card (or one project) at a time with how far along they are, and the
person decides. Nothing here needs the assistant. With Ask set up, a model suggests a decision for
each card (`ai-assistant-v1.md`, section 9), and the person still decides. The numbers are in the
`guided.limits` block of the fixture.

### 14.1 Facts about a task

For a task and today's local date:

- `age_days` = today minus the local date of `created`.
- `untouched_days` = today minus the local date of `updated`.

A missing or unreadable timestamp gives null, and a rule that needs it does not match.

### 14.2 Queues

A session takes its queue when it starts: the task ids, in order. The card shows the task as it is
when the card comes; a task done or deleted by then is passed over. Hidden tasks (section 10.1)
and tasks the person cannot change (permission 0, or in an archived project; section 9.1) are never
in a queue.

| Queue | Tasks | Order |
|---|---|---|
| `inbox` | open tasks of the Inbox project | the Inbox's task order (section 12) |
| `overdue` | open overdue tasks (section 2) | due date, the oldest first; ties by id |
| `waiting` | open tasks outside the Inbox, without a due date, not repeating, with `untouched_days` of at least `waiting_days` | `untouched_days`, the highest first; ties by id; at most `waiting_max` |

### 14.3 Cards

A card shows the task's title, project, due date and labels, and how long ago it was added
("Added 3 weeks ago", 14.6). Its choices:

- **When**: the When panel's quick choices (Today, Tomorrow, This weekend, Next week), a date
  picked in the When panel, and No date when it has one.
- **Project**: any project the person can change that is not archived.
- **Title**: edited on the card.
- **Complete**, **Delete** (asked first when the person asks to confirm deletes) and **Skip**.

The choices made on a card are written together when the person goes on (**Next**), through the
usual paths: a merge patch with the changed fields, the project move, queued when offline. Next on
a card without changes is Skip. **Back** shows the previous card again, with its values as they
are now. Complete and Delete write at once and go on. The session ends with what it changed
("Sorted 12: 5 scheduled, 4 moved, 2 completed, 1 deleted") and **Undo all**, which puts back
every change except deletes.

### 14.4 Project review session

- The queue holds the projects due for review (section 4) that are not archived and that the person
  can change, without the Inbox when reviews leave it out. Order: never reviewed first, then
  `daysUntil` (lowest first), then path lowercased, then id.
- Each project gets one page, about its own tasks (a subproject is reviewed as a project of its
  own):
  1. Its path, when it was last reviewed, and the health line (14.5).
  2. **Still working on it?** Keep, or Archive (not offered for the Inbox). Archive goes on to the
     next project without marking this one reviewed.
  3. **Untouched**: its open tasks with `untouched_days` of at least `review_untouched_days`, the
     highest first, ties by id. Each can be kept, given a date or No date, completed or deleted,
     with the card's choices.
  4. **Next step**: the first open task in the project's task order, or the one the model suggests,
     with the When quick choices. The person can name a new task instead; it is created in the
     project.
  5. **Mark reviewed** records the review (section 4) and goes on; **Skip** goes on without it.

### 14.5 Health

A project's health line is built from its own open tasks, hidden tasks left out:

- `open`: the number of open tasks.
- `untouched`: open tasks with `untouched_days` of at least `review_untouched_days`.
- `overdue`: open overdue tasks (section 2).
- `scheduled`: true when an open task has a due date today or later.
- `last_done_days`: today minus the local date of the latest `done_at` among the project's done
  tasks the app has; null when it has none.

The line joins these parts with ` · `, in this order, leaving out a part whose condition fails:

| Part | When |
|---|---|
| `No open tasks` / `{open} open` | always: the first when `open` is 0 |
| `{untouched} untouched for {review_untouched_days}+ days` | `untouched` above 0 |
| `{overdue} overdue` | `overdue` above 0 |
| `nothing scheduled` | `open` above 0 and `scheduled` false |
| `last done {ago}` | `last_done_days` not null (14.6) |

### 14.6 How long ago

`ago(days)`: 0 `today`, 1 `yesterday`, 2 to 13 `{days} days ago`, 14 to 59 `{days / 7} weeks ago`,
60 to 729 `{days / 30} months ago`, from 730 `{days / 365} years ago` (whole numbers, rounded down).
A card says `Added {ago}`. The unit and the number are the rule; the words are shown from the
app's catalog (section 28), as are the health line of 14.5 and the titles of 14.7 and 14.8.

### 14.7 Weekly review

A checklist of steps in this order:

| Step | Title | What it shows | Count |
|---|---|---|---|
| `inbox` | Sort the Inbox | the `inbox` session | the `inbox` queue |
| `mind` | Anything on your mind? | brain dump when dictation is ready, otherwise quick add | none |
| `done` | Look back | tasks completed in the last 7 days (`done_at` local date today − 6 or later), the newest first | those tasks |
| `overdue` | Overdue | the `overdue` session | the `overdue` queue |
| `upcoming` | Look ahead | open tasks due from tomorrow to today + `look_ahead_days`, by due date then id | those tasks |
| `review` | Review projects | the project review session (14.4); left out while reviews are off | the review queue |
| `waiting` | Waiting a long time | the `waiting` session | the `waiting` queue |

- `done` and `upcoming` show tasks of projects that are not archived, hidden tasks left out; they
  are only looked at, and their rows open the task.
- **Next** opens the first step not done. Any step can be opened. A step is done when its session
  ends or the person marks it done; a step whose count is 0 is done from the start. `mind` is
  never done from the start.
- **Finish** is offered at any time. It writes `weekly_review.last` (section 11.3) with today and
  shows what the review changed.
- The weekly review is **due** when `weekly_review.last` is missing, unreadable, or at least
  `weekly_due_days` days before today.

With Pro on, Pro's steps come first (section 21.11). A project review session offers On hold
beside Keep and Archive while Pro's availability layer is on (`project_status.<id>`).

### 14.8 Ask's agenda

When Ask opens on a conversation without messages, it lists these, in this order, each only when
its count is above 0 (the weekly review only while it is due):

| Item | Title | Count | Detail |
|---|---|---|---|
| `inbox` | Sort the Inbox | the `inbox` queue | `{n} waiting over a week` when `n`, the tasks of the queue with `age_days` of at least `inbox_age_days`, is above 0 |
| `overdue` | Sort out overdue | the `overdue` queue | none |
| `review` | Review projects | the review queue (14.4); none while reviews are off | none |
| `weekly` | Weekly review | none | `Last done {ago}`, or `Not done yet` |

Each item opens its session. The starters of `ai-assistant-v1.md` section 5.7 follow.

### 14.9 Vectors

`guided.world` holds one account's projects (`id`, `title`, `parent`, `archived`, `permission`,
`review`: `"never"`, `"excluded"` or `{"last", "cadence"}`) and tasks (`id`, `title`, `project`,
`done`, `due` and `due_time` (a local date and an optional `HH:MM`), `created`, `updated`,
`done_at` (local times), `repeats`, `position`, `hidden` (its description holds a marker)), with
`today`, `inboxProjectId` and the review settings. `guided.queues` gives each queue's ids,
`guided.health` each project's facts and line, `guided.weekly` each step's count (and the `done`
and `upcoming` ids), `guided.agenda` the items for a `weekly_review.last`, and `guided.ago` the
phrases.

### 14.10 Plan my day

A session on one day, today or tomorrow, from the Plan screen (section 16.9). It has four steps, and
works the same with or without the assistant (`docs/ai-assistant-v1.md` section 10). The day can be
changed in the first two steps. Tasks the person cannot change are left out of every step.

**Leftovers.** Open tasks whose due date is before today or whose block is on a day before today,
oldest first (the earlier of the two, then id). They are not the session's day: they wait until the
person decides, and each can be skipped. An action is written at once:

| Action | Writes |
|---|---|
| Today, Tomorrow | `due_date` that day, date-only, and the time removed (16.2) |
| No date | `due_date` null, and the time removed |
| Done | `{ "done": true }` and nothing else |

A task that got an action stays in the list for the rest of the session, in the place it had: it is
ordered by what it was before the action, among the tasks still to decide, and says what happened
in place of the actions.

**Choose.** The person ticks what they will do. The groups hold no task twice, in this order:

- *On the day*, ticked to start with: due on the day or with a block on it, and on today also the
  overdue tasks, in Fit order (16.6).
- *Inbox*: tasks of the Inbox without a due date, in the Inbox's order.
- *Coming up*: due one to three days after the day, without a block on the day, by due date, then
  priority from high to low, then id.
- *Added*: the ticked tasks that are in none of the groups above and not on Add more's list as shown,
  in the order they were ticked.

**Add more** comes last. It lists open tasks to tick from a list the person picks, or found by
title. Standalone lists (25.3) are left out, except in the project the person picks.

- *No date*: tasks without a due date, by priority from high to low, then id.
- *Next 7 days*: due after the day and at most seven days after it, by due date, then priority
  from high to low, then id.
- *A project*: its tasks, in its order.
- *Found*: while the find text is not empty, in place of the list, every open task whose title holds
  the text (trimmed, any case), by due date (tasks without one last), then priority from high to low,
  then id.

A list leaves out the tasks of On the day, Inbox and Coming up. Found tasks are not left out: each
says which of those groups holds it, and its tick is the same tick. Add more shows ten tasks at a
time and the person asks for ten more. A tick stays whatever list is picked or text is found: a
ticked task counts in the meter and the draft wherever it is, and one that is no longer shown moves
to Added.

Each task to place has a length: the person's choice, else the assistant's, else
`planner.default_length`. **To place** is the ticked tasks without a block on the day, less those
kept without a time. The meter shows the tasks ticked, the minutes to place (a task placed by hand
counts its own length) and the free time of the day (16.6). **Over** is the minutes to place less
the free time, when that is above zero.

**Arrange.** A draft on the timeline, not saved. Blocks the person placed come first, and count as
busy. Then, with the assistant's order, its starts that still fit, in its order. Then the rest take
the next free slot (16.6) in Fit order. A task with no slot left stays in the list and says so. The
person can drag, stretch or keep a task without a time; the rest of the draft is laid out again
around it.

**Accept** writes one merge patch per task:

| Task | Writes |
|---|---|
| In the draft | As a drop on a time (16.2): `start_date`, `end_date`, and the due rule |
| Kept without a time, or no slot left, and not due on the day | `due_date` the day, date-only, and the time removed |
| Kept without a time, or no slot left, and due on the day | Nothing |
| Ticked with a block on the day | Nothing |

**Ready.** A summary of the day (with a time, without a time, still free), and:

- *Undo all* writes back what the session changed, Leftovers and "can wait" included: the due date,
  start, end and reminders each task had, and reopens what it completed. It deletes nothing.
- *Remind me when each block starts* adds `{ "relative_to": "start_date", "relative_period": 0 }` to
  each open block of the day that does not have one; off removes those. It is written at once and
  Undo all takes it back.
- *Ask me to plan tomorrow* is a per-device time for one notification each evening while the planner
  is on.

Vectors: `planSession` in `cross-app-semantics-v1.json`, with `now`, `hours`, `defaultLength`,
`inboxProjectId` and `tasks` (local wall-clock times; absent fields are done false, due, start and
end null, priority 0, project 2); `leftovers`, `leftoverActions`, `leftoverRows` (`handled`: the
tasks that got an action, in the order handled; `after`: the due date such a task has now when it is
still a leftover, else it has left the queue; `expect` the ids listed), `groups` (`onDay`, `inbox`,
`comingUp`), `addMore` (a `list`: `no_date`, `next7` or `project` with the tasks of `project` in the
order given, or a `find` text; `expect` the ids listed and, for found tasks, `in`: the group that
holds each, `onDay`, `inbox` or `comingUp`), `added` (`ticked` in the order ticked, `shown`),
`freeRanges`, `meter`, `draft`, `accept` and `reminders`.

---

## 15. Duplicating a task

Duplicate (the editor's menu, a task's context menu on the desktop, the selection's menu) makes a
new task from an existing one. Both apps copy the same things, so a copy made on either device is
the same task.

| Copied | Not copied |
|---|---|
| title (unchanged), description, due date, start date, end date, priority, repeat (`repeat_after`, `repeat_mode`, and the repeat pattern of section 27), reminders (absolute and relative), labels | done and `done_at` (a copy is always open), comments, attachments, relations other than subtasks, a location reminder (11.7), position |
| assignees, on a project that is shared (9.1) | |
| subtasks, duplicated the same way as open subtasks of the copy, nested ones included | |

- The copy goes to the same project, where any new task goes: the end of the project's order.
- It is created through each app's ordinary create, so it works offline; labels, assignees and
  subtasks follow the create the way they follow any new task. An app that links a subtask only
  once both tasks are on the server (the desktop) makes an offline copy without its subtasks and
  says so.
- Several selected tasks are each duplicated once; a selected subtask whose parent is selected too
  is only copied with that parent.
- Hidden tasks (section 10) are never shown, so they cannot be duplicated.
- **Copy titles** (the selection's menu) is something else: it puts the titles of the selected
  tasks on the clipboard, one per line, for pasting outside Vicu.

---

## 16. Time blocks

A time block says when the user means to do a task. It sits on top of the due date: the due date
says which day a task belongs to and when it is due, the block says what time is set aside for it. A
task without a block is a complete task, and nothing moves on its own.

### 16.1 What a block is

- A block is the task's own `start_date` and `end_date`. It is stored nowhere else: not in the
  description (any `vicu-` marker hides a task, section 10.1) and not in a synced preference.
- A task has a block when both are set, the end is after the start, they are at most 12 hours apart,
  and the end is no later than the midnight that ends the start's local day.
- The block's day is the local date of its start.
- Anything else in those fields (a start date alone, several days, a Gantt bar from Vikunja's web
  app) is not a block. It is ignored by this section and never rewritten. With Pro, a start date
  alone means the task is not available before it (section 21.3); every reader of `start_date`
  goes through this test first.

### 16.2 Changing a block

Each action sends only the fields it changes, as a merge patch.

| Action | Writes |
|---|---|
| Drop a task on a time | `start_date`, `end_date`, and the due rule. The length is the block's own if it has one, else `planner.default_length`. |
| Move a block, on its day or to another | `start_date`, `end_date`, and the due rule. |
| Move a block to another day (a day picker, or a day in the strip or header) | `start_date` and `end_date` at the same wall-clock times on that day (the end held at midnight), and the due rule. |
| Drag the bottom edge | `end_date` |
| Drag the top edge | `start_date` and the due rule. The end stays. |
| Draw on an empty time | A new task with `title`, `due_date` (that day, date-only), `start_date` and `end_date`, in the project being browsed, else the Inbox. |
| Drop a task on a day without a time | `start_date` and `end_date` null, `due_date` that day, date-only. |
| Remove the time | `start_date` and `end_date` null, and any reminder relative to either removed. The due date stays. |
| Complete | `{ "done": true }` and nothing else. The server moves a repeating task's start and end with it; with a repeat pattern the app does (section 27.4). |

**The due rule:** if the task has no due date, or its due date is before the block's start, the due
date becomes that day, date-only. Otherwise it stays: a later date is a deadline.

Gestures work in 15-minute steps. A dragged block is at least 15 minutes and stays within 16.1. A
block cannot be placed on a past day.

### 16.3 When the due date changes

Anything that sets a due date (a list's quick choices, postpone, a calendar, dragging in Upcoming)
also applies these rules in the same patch, when the block is on the day of the old due date:

- The new due date is on another day: the block moves to that day, at the same wall-clock times.
- The new due date is before today: the time is removed.
- The due date is cleared: the time is removed.

A block on any other day stays, and so does a block when only the due date's time changes.

### 16.4 Lists and rows

- The Today list also holds tasks with a block starting today (section 2). Upcoming, custom lists,
  overdue and the guided queues read the due date only.
- A row with a block shows it with `row.block` (section 8.3), next to its due phrase as usual. A
  date-only due date on the block's own day is left out, because the block already says that day.
  When that due date is overdue, the block phrase takes the overdue style in its place, so the row
  says the day once and still warns. A due date with a time, or on another day, stays beside the
  block. Vectors: `timeBlocks.rowDates`.
- **A day's tasks without a time** sit in a row above that day's timeline, on every view of the
  planner: open tasks whose due date is that local day, date-only (a legacy midnight counts), and
  that have no block on that day. A task with a due time is a marker instead (16.7), and an overdue
  task is not in it, because it is not due that day. Dropping a block on the row is "Drop a task on a
  day without a time" (16.2).

### 16.5 Reminders

- A new task created with a block gets the default reminder relative to its start when the setting
  says relative to the due date, and at the setting's own field otherwise. The reminder's time comes
  from that field. A date-only due date would otherwise put "1 hour before" at 22:59:59.
- Changing a block never adds a reminder. A reminder relative to the start or end follows the block
  (the server recalculates it).

### 16.6 Free time and fitting

- **Busy** is the day's open blocks and the busy events of section 20.2 (your Events and connected
  calendars). Routine times and due-time markers have no length and are never busy.
- **Free time** is the work hours (`planner.hours`; today, from now) minus busy time, with overlaps
  counted once.
- **The next free slot** is the first 15-minute line from the start of the work hours (today, from
  now) where the length fits without touching busy time and ends inside the work hours. There may be
  none.
- **Fit** orders tasks overdue first, then priority from high to low, then due date from earliest,
  with no due date last, then id. Each takes the next free slot at `planner.default_length`. What
  does not fit is left out.

### 16.7 Tasks with a due time

On the timeline, a task with a time-of-day due date and no block is a marker at that time. It has no
length. Dragging it places it like any task (16.2).

### 16.8 People and offline

A block follows the task's permissions (section 9.2): someone who can only view sees it and cannot
change it. Changes queue offline like any other merge patch.

### 16.9 The planner setting

The Plan screen is a per-device option, off by default. When it is off there is no Plan entry and no
Day view on Today. Sections 2, 8, 16.3 and 16.5 hold either way, because they read synced data and
every device must agree on it.

### 16.10 Vectors

`timeBlocks` in `cross-app-semantics-v1.json` covers what a block is, placing and the due rule, due
date changes (including the daylight-saving weeks in both test zones), moving a block to another day
(`moveToDay`), a day's tasks without a time (`topRow`), removing the time, the lists,
the default reminder, the next free slot, free time, fit, the row text and the two preferences.
`nlp-corpus-v1.json` covers section 5.4 with the new fields `start` and `end`.

## 17. Search filters

Search can be narrowed by four filters, shown under the search field or page header. They hold for
one search only: nothing is saved or synced, and they reset when the person leaves search. A saved
search is a custom list. Filters work without any text; with no text and no filter there are no
results. They are evaluated on the device after the text has matched, on the full set before hiding
nested subtasks (section 3.2). Hidden tasks never match.

| Filter | Values | Meaning |
|---|---|---|
| `date` | `all` (default), `overdue`, `today`, `this_week`, `this_month`, `no_due_date`, `range` | On the local due date, by day. The windows of section 3.1 with `include_overdue` false: a filter for this week does not bring back last week. |
| `from`, `to` | local dates, with `range` | `from` <= local due date <= `to`, both days included, whichever way round they were picked. A task without a due date is outside every range. |
| `status` | `all` (default), `open`, `done` | `all` shows both; mobile keeps its Completed section. |
| `label_ids` | ids | The task has at least one of them. Empty is no condition. |
| `priorities` | numbers | The task's priority is one of them. Empty is no condition. |

What is sent to the server is only a superset: `q` with the text, `filter` with the date and status
and, when there is no text to narrow the read, `labels in` and `priority in`.

### 17.1 Vectors

`searchFilters` in `cross-app-semantics-v1.json` runs over the same `tasks` as `customLists`.

### 17.2 Labels on a project page

A project's page can be narrowed to some of its labels, to see part of a project without making a
custom list. Like the search filters it is for the person reading: nothing is saved or synced, and
the choice goes when the page is left (another project, another screen). A filter button sits next
to the project's menu and opens a bar under the page header with one choice per label.

- **The labels offered** are those of the tasks the page lists, its own and its sections', after
  everything else that decides what the page holds (hidden tasks, Pro's availability view, Work and
  Personal of section 22.4). Each shows how many of those tasks carry it. They are ordered by title,
  compared in lowercase character by character (UTF-16 code units), then by id. A picked label that
  no listed task carries any more stays in the bar with 0 until it is unpicked. With no label to
  offer and none picked there is no button.
- **What shows.** With labels picked, a task shows when it has at least one of them (`label_ids` of
  section 17). Where the page shows subtasks under their parent, a row under a shown row is shown
  with it; a subtask that matches while its parent does not is listed as the page would list it
  without its parent (the rule of 22.4). A section with no task left, in itself or in its own
  sections, is not drawn while labels are picked.
- **What is said.** While labels are picked the button carries their number, also with the bar
  closed, and one line under the list says how many of the page's tasks are left out, with Show all,
  which unpicks every label.

`projectLabelFilter` in `cross-app-semantics-v1.json`: `choices` gives the labels offered in order
with their counts, `shown` the ids shown in the list's order. `parent` is the task a row is nested
under on the page.

## 18. Task templates

A template is a task to start from, saved by the person from a task they already have. Templates
are one entry each in the synced preferences (`template.<id>`, section 11.3), so they reach every
device of the account and nobody else; they are not hidden tasks. `<id>` is a random id made by the
device that saved it.

| Field | Value | Left out means |
|---|---|---|
| `title` | text, required. It is the template's name; a template has no other. | the entry is not a template and is ignored and kept |
| `created_ms` | when it was saved, epoch milliseconds. Top level only. Templates are listed by it, ties by id. | 0 |
| `project_id` | a project id. Top level only. | see 18.2 |
| `notes` | the description | empty |
| `labels` | label ids | none |
| `priority` | number | 0 |
| `due` | `{"days": n, "time": "HH:mm"}`, `time` left out for a date-only due date | no due date |
| `repeat_after`, `repeat_mode` | as on a task | no repeat |
| `repeat_pattern` | the task's repeat pattern (section 27), when it applies; the task made from the template gets it, due on its first day from the template's due day | no pattern |
| `reminders` | `[{"relative_period": s, "relative_to": "due_date"}]` | none |
| `subtasks` | templates of the same shape, in order, without `created_ms` and `project_id` | none |

A field at its default is not written. Unknown fields at the top level are kept when a template is
edited.

### 18.1 Saving a task as a template

"Save as template" is in the task's menu, above Delete, and saves at once: the title is the name, so
nothing is asked. It answers with "Saved as a template" and an Edit action.

- `due.days` is the local due date minus today, never below 0: a task overdue when saved gives 0.
  `due.time` is the local time of day; a date-only due date has none (section 1).
- Only reminders relative to the due date are kept, and only with a due date. A reminder at a fixed
  time, or one relative to a start or end date, is left out.
- Images are left out of the notes (`[[image:ID]]`, `[[image-pending:UUID]]` and `<img>`): they are
  attachments of the task saved.
- Subtasks are taken nested, done or not, each by the same rules. A relation cycle stops at the task
  already taken.
- Never taken: done state, comments, attachments, assignees, start and end dates, positions and any
  link back to the task saved.
- A template of more than 16 KiB of JSON is refused with a message. The carrier is one description.

### 18.2 Making a task from a template

Choosing a template makes the task at once and opens it with its title selected. It goes through the
ordinary create, label and subtask paths, so it works offline like any new task.

- `project_id` is used when the person can still write to that project; otherwise, or when it is
  left out, the task goes where a new task would go at that moment.
- A label that no longer exists is skipped.
- The due date is the local date today plus `days`, at `time`, or date-only (section 1).
- A task with a due date and no reminders gets the default reminder, like any new task. Subtasks get
  exactly what the template holds. A subtask goes in the task's project.

### 18.3 Where templates show

Quick add and the desktop's new task row have a Template button, last among their buttons, only when
the account has a template. Long press on the phone, or the small arrow on a desktop row, offers Edit
and Remove (with Undo). There is no list of templates in Settings. Edit opens the sheet or new task
row with the template in it, due date as the date it would be today, and writes the same entry;
the title is taken as typed, without quick-add parsing. A subtask kept by the edit, matched by title,
keeps its fields and its own subtasks.

### 18.4 Vectors

`taskTemplates` in `cross-app-semantics-v1.json`: `capture` (a task, written as local wall-clock
times, and what is saved), `apply` (a template and today, what the new task gets) and `read` (entry
values that are or are not templates).

## 19. Subtask lists

A task's subtasks are a list of their own: a shopping list per store, steps of a job. Two people on a
shared project work on the same list, so its order lives on the server where both read it, and an
open list is read again while it is on screen.

### 19.1 Order

Vikunja keeps a `position` per task and per project view, and everyone who can see a project reads
the same positions. The order of a task's subtasks is their positions in the **order view** of the
parent's project:

- The order view is the project's first view of kind `table` (lowest view `position`, then lowest
  id), else its first view of kind `list`. A list view usually has the filter `done = false`, which
  hides done subtasks; a table view usually has none, so it can give every subtask its position.
  Vikunja's own table view sorts by its columns and never shows these positions.
- **Reading.** One request: the order view's tasks with `filter=id in <ids>`, the ids being the
  subtasks in the parent's project. A subtask's position is the `position` that answer gives it. A
  position of 0 or less, or none (the view's filter hides it, it is in another project, it has not
  been read), is **no position**. Vikunja gives a task moved in from another project position 0, so
  a task that moves in when it is made a subtask (section 24.1) comes after the others.
- **Sorting.** Subtasks with a position come first, by position; equal positions keep the server's
  order (the order of `related_tasks.subtask`). Subtasks with no position follow in the server's
  order.
- **Moving** one subtask (a drag, Move up, Move down, Move to top, Move to bottom) writes one
  position, with `PUT /tasks/{id}/position` and the order view's id: the middle between its new
  neighbours' positions; half of the first position at the top; the last position plus 65536 at the
  bottom. When a neighbour has no position, or the two neighbours are less than 1 apart, the whole
  list is **renumbered** instead: every subtask in the parent's project, in the new order, gets
  65536 times its place counted from 1, written one at a time.
- **New subtasks.** Vikunja gives a new task half of the lowest position in each view, which would put
  every new subtask first. So the app that makes a subtask (the add field, a template, a brain dump
  or Duplicate) moves it to the end, as Move to bottom does, as soon as it has its server id; a create
  queued offline is moved when it is sent. Several made in one go are moved in the order they were
  made. Duplicate moves the copy to just after the original instead (19.4). A subtask made elsewhere
  (Vikunja's web app, another tool) comes first until someone moves it.
- **Sort A to Z** renumbers the list by title: compared ignoring case and accents in the reader's
  locale, equal titles keeping their order. **Done to the end** renumbers the open subtasks in their
  order, then the done ones in theirs. Both change the order for everyone, like a move.
- Moving needs write access to the parent's project, and only subtasks in that project can be moved.
  A subtask or parent that exists only on this device has no id, so it cannot be moved until it has
  reached the server.
- **Version 1** kept the order in the account's synced preference `subtask_order.<taskId>` (ids in
  order). While a task has that entry, it orders the list instead of the positions: listed ids
  first, in the listed order, the rest after in the server's order; anything in it that is not a
  number is ignored, and a value that is not a list acts as no entry. The next move, sort or Done to
  the end renumbers the list (the order shown after the change) and then writes the entry `null`.
  Nothing writes `subtask_order` any more.

`subtaskOrder` in `cross-app-semantics-v1.json` holds the vectors: `orderView`, `sort`, `legacy`,
`move`, `sortAZ` and `doneToEnd`.

### 19.2 Done subtasks

Where done subtasks are shown is the person's own choice per list, the synced preference
`subtask_done.<taskId>` (section 11.3); it never changes the order.

- `null`, the default: done subtasks stay in their place in the order.
- `"end"` (Keep done at the end): the open subtasks first, then the done ones under a heading
  **Done**, each in the order.
- `"hide"` (Hide done): only the open subtasks; a line **3 done** after them shows the done ones, at
  the end, until the list is closed.
- Any other value acts as the default and is kept.
- A subtask that becomes done while the list is on screen, by this person or anyone else, stays where
  it is until the list is opened again, shown as done. One that is reopened goes back to its place
  at once.

`subtaskOrder.done` holds the vectors.

### 19.3 Finding a subtask

The field that adds a subtask also finds one. Once its text has a character that is not a space:

- The subtasks whose title contains the text are listed under the field, ignoring case and accents
  (both decomposed, combining marks dropped, then lower case without a locale; the text is trimmed):
  open ones first, then done ones, each in the list's order, at most 5.
- A done one offers **Untick**, which reopens it and clears the field. An open one is only shown, so
  nothing gets added twice by mistake.
- Done or Enter still adds the text as a new subtask, as before, and the field stays open for the
  next one.

The desktop also has **Find** above the list, which shows only the subtasks that match by the same
rule. `subtaskOrder.find` holds the vectors.

### 19.4 A subtask's menu

A subtask row has a menu: right-click or its More button on the desktop, a long press on the phone
(keep holding and move to drag it instead). It holds Move to top and Move to bottom (and Move up and
Move down on the desktop), Duplicate, Open, Remove from parent (section 24) and Delete.

- **Duplicate** copies the subtask as section 15 copies a task, makes the copy a subtask of the same
  parent, and places it right after the original (19.1).
- **Delete** is the app's ordinary task delete, with its confirmation setting.
- A move is offered only where the subtask can go, and none to a person without write access.

### 19.5 Reading an open list again

While a task's editor (phone) or open task card (desktop) is on screen, the app is in front and the
screen is on, the task and its subtasks' positions are read again every **15 seconds**. Leaving the
task, or the app going to the background, stops it; coming back reads at once and then every 15
seconds again. No other list is read more often for this.

- A read is skipped while the person drags a subtask, while a field of that task has unsaved text,
  and while changes to that task or its subtasks wait to be sent.
- What a read brings is taken in by the ordinary rules: the editor keeps edits that are not saved
  yet, and the notes rule of the description format applies.
- On a shared project (section 9.1), a subtask someone else made that arrives while the list is on
  screen shows their name after its title (`created_by`, section 9.3) until the list is opened again.
  Vikunja does not record who completed a task, so a tick carries no name.

## 20. Events and calendars

The Plan screen (section 16.9) shows everything that takes your time: your tasks' blocks, your own
**Events**, typed by hand, and the events of the **calendars** you connect. Events and calendar
events appear on the Plan screen only: its Day, 3 days and Week views and Plan my day (14.10). They
are never on Today (the phone's Today Day view included), in lists, in Quick View, in notifications
or reminders, and never in the task caches.

- Vicu never writes to a connected calendar. Only your own Events are Vicu's to change.
- Your Events sync (20.3). Connected calendars and their settings belong to the device and never
  sync; their addresses, passwords and tokens never leave it (20.9, 20.11).
- The assistant only ever gets free time (20.2), never an event's title, place or calendar.

### 20.1 An event

An event is one occurrence, its recurrence already expanded.

| Field | Meaning |
|---|---|
| `calendar` | where it comes from: a connected calendar's id on this device, or `vicu:events` for your own Events |
| `start`, `end` | instants. An all-day event runs from the local midnight of its first day to the local midnight after its last day |
| `allDay` | a date without a time |
| `busy` | busy (iCalendar opaque, the default) or free (`TRANSP:TRANSPARENT`, a calendar's "show as free") |
| `tentative` | not yet accepted (`STATUS:TENTATIVE`, a calendar's own tentative state) |
| `title`, `place` | as the calendar has them; Busy only drops them (20.8) |

**On a day.** A timed event covers, on a local day, the part between that day's midnight and the
next, in wall-clock minutes from the day's midnight; 1440 is the midnight that ends the day. An event
that crosses midnight is on both days, and one that runs for several days covers the whole of the
days between. Minutes are wall-clock minutes, so the timeline's hour lines stay right on the day of a
clock change. An event that ends where it starts has no length and is on no day's timeline. An
all-day event is on each day from its first to its last.

### 20.2 Busy time

This extends section 16.6. The busy time of a day is:

- the day's open blocks (16.6), and
- the busy, timed events of calendars that count, each clipped to the day (20.1).

Not busy: all-day events (a holiday or a birthday does not fill the day), free events, events with
no length, and the events of a calendar whose **Counts as busy** is off or that is not shown.
Tentative events are busy. Your own Events always count as a calendar: each one is busy unless its
`busy` is false, and an all-day Event never is (20.3).

Overlaps are counted once. Free time, the next free slot and Fit (16.6), and Plan my day (14.10: the
meter's free time, the draft's busy time, the free time the assistant gets) all use this busy time.
The assistant is sent the free ranges only.

### 20.3 Your Events

An Event is a time you are not available that is not a task: nothing to tick, nothing to track. A
weekly manager call, a monthly review, a month-end close. Each Event is one entry in the synced
preferences (`event.<id>`, section 11.3), so it reaches every device of the account and nobody
else. `<id>` is a random id made by the device that created it. Events are not hidden tasks and are
never written to a task.

| Field | Value | Left out means |
|---|---|---|
| `title` | text, required; read trimmed | the entry is not an Event |
| `start` | the first day, `YYYY-MM-DD`, required | the entry is not an Event |
| `time` | the start, `HH:mm` in 24-hour local time | all-day |
| `minutes` | the length, a whole number from 1 to 1440; required with a `time` | (with a `time`: the entry is not an Event) |
| `repeat` | the repeat rule (20.4) | does not repeat |
| `until` | the last day it may happen on, `YYYY-MM-DD` | no end |
| `skips` | days left out, `YYYY-MM-DD` | none |
| `busy` | `false`: a timed Event that does not count as busy | a timed Event is busy; an all-day Event never is |

- **Wall-clock times.** An Event at 10:00 is at 10:00 local time on each of its days, through a
  clock change and on a device in another time zone. It ends `minutes` later on the clock, on the
  next day when that is past midnight: an Event at 00:30 for 180 minutes on the night the clock goes
  back ends at 03:30.
- **What is not an Event.** A value of the wrong type, without a required field, with a field
  outside its values, or with a repeat kind this version does not read is not an Event: it is not
  shown and not busy, and it is kept unchanged. Wrong optional values read as their default: an
  `until` that is not a date is no end, a skip that is not a date is dropped, a `busy` that is not
  true or false is the default.
- **What is written.** The fields without their defaults: `time` and `minutes` only for a timed
  Event, `busy` only when it is false on a timed Event, `repeat` only when it repeats, `until` only
  when set, `skips` only when not empty, sorted and each day once. Inside `repeat` every field is
  written, `every` included.
- **Unknown fields** are kept and written back when the Event is changed.
- Deleting an Event writes `null` (section 11.2). Lists of Events (the Plan gear, Settings) are by
  title, then id.

### 20.4 The repeat rule

Vicu's own small rule, not iCalendar's RRULE, so both apps read it exactly the same. `repeat` is an
object with a `kind` and `every`, a whole number from 1 to 99 (left out, it reads as 1). Weekdays
are numbered 0 (Sunday) to 6 (Saturday).

| `kind` | Other fields | Happens on |
|---|---|---|
| `none` | | the first day only |
| `daily` | | every `every` days from the first day |
| `weekly` | `days`: one or more weekdays | those weekdays, in every `every`th week counted from the week of the first day. Weeks start on Monday, whatever the week start of section 2.1 |
| `monthly-date` | `date`, 1 to 31 | that date, in every `every`th month counted from the first day's month. A month without the date (the 31st in April, the 30th in February) has none |
| `monthly-weekday` | `week`: 1 to 4, or -1; `weekday` | the `week`th such weekday of the month (the 1st to 7th are the first week, the 8th to 14th the second, and so on), or with -1 the last one, in the month's last seven days; in every `every`th month |
| `yearly` | | the first day's month and date, every `every` years. 29 February happens only in leap years |

- The first day is the earliest day, and the weeks, months and years count from it. It is a day the
  Event happens on only when the rule gives it: weekly on Monday and Thursday from a Sunday starts on
  the Monday after.
- No day after `until`, and none of the `skips`.
- The rule has no time: each day it gives has the Event's `time` and `minutes`.

### 20.5 The repeat choices

Making an Event on a day offers these repeat choices, in this order:

| Choice | Rule | Offered |
|---|---|---|
| Does not repeat | `none` | always |
| Every day | `daily`, every 1 | always |
| Every weekday | `weekly`, every 1, Monday to Friday | when the day is Monday to Friday |
| Every Tuesday | `weekly`, every 1, the day's weekday | always |
| Every 2 weeks on Tuesday | `weekly`, every 2, the day's weekday | always |
| Monthly on the 24th | `monthly-date`, the day's date | always |
| Monthly on the fourth Tuesday | `monthly-weekday`, the day's week (first, second, third, fourth) and weekday | when the day is the 1st to the 28th |
| Monthly on the last Tuesday | `monthly-weekday`, week -1, the day's weekday | when the day is in its month's last seven days |
| Every year on November 24 | `yearly`, every 1 | always |

Every choice happens on the day it is offered for. A day can have both the fourth and the last
weekday (24 November 2026); the 29th to the 31st have only the last. Changing an Event offers the
choices of the day its changed rule starts on (20.6).

How a rule reads, in the list and the popover:

| Rule | Text |
|---|---|
| `none` | Does not repeat |
| `daily` | Every day; Every 3 days |
| `weekly`, every 1, Monday to Friday | Every weekday |
| `weekly` | Every Monday, Wednesday; Every 2 weeks on Tuesday. Days are named Monday first, Sunday last |
| `monthly-date` | Monthly on the 31st; Every 2 months on the 15th |
| `monthly-weekday` | Monthly on the second Tuesday; Monthly on the last Friday; Every 3 months on the first Monday |
| `yearly` | Every year; Every 2 years |

Ordinals: 1st, 2nd, 3rd, 4th to 20th (11th, 12th and 13th included), 21st, 22nd, 23rd, 24th to
30th, 31st.

### 20.6 Changing an Event

The Event's popover or sheet (title, all day, time, length, repeat, ends on, counts as busy) and the
timeline (20.7) change an Event. A change sets any of `title`, `time` (null: all-day), `minutes`,
`busy`, `repeat` and `until`, and may move the occurrence to another day. When the Event repeats the
app asks **All times**, **This time only** or **This and following**; an Event that does not repeat
is changed for all times without asking.

| Choice | Writes |
|---|---|
| All times | The Event's own entry with the changes. A move to another day, n days away, moves the first day, `until` and each skip by n days, and the rule with it (below). |
| This time only | The occurrence's day joins the Event's skips. A new Event with a new id that does not repeat: the Event's fields, unknown ones included, with the changes, on the occurrence's day or the day it moved to, without `until` and skips. The two are not linked: changing either later leaves the other alone. Changing the repeat or the end is never "this time only". |
| This and following | The Event's `until` becomes the day before the occurrence, and its skips after that are dropped. A new Event with a new id starts on the occurrence's day, or the day it moved to: the Event's fields, unknown ones included, with the changes, the Event's `until`, and its skips from the occurrence's day on (both moved by n days when it moved). When the Event has no occurrence before that day (skipped days do not count), this is "all times". |
| Skip this one | The day joins the skips. |
| Delete | The entry becomes `null`. |

**The rule moved with an occurrence** n days: `none`, `daily` and `yearly` follow the first day.
`weekly` moves each of its weekdays by n days. `monthly-date` takes the new day's date.
`monthly-weekday` takes the new day's weekday and week: the last when the new day is a fifth
weekday, or when the rule said last and the new day is in its month's last seven days. A repeat set
in the same change is used as it is.

**The repeat choices of a change** are those of 20.5 for the day the changed rule starts on, so the
times a change is for are chosen before its repeat:

| The change is for | Choices of |
|---|---|
| All times, and an Event that does not repeat | the Event's first day (`start`) |
| This and following | the occurrence's day; the Event's first day when this is "all times" (no occurrence before) |
| This time only | none: the repeat is not changed this time only |

The rule the Event already has may not be among them; it is shown as it reads (20.5) until another
choice is made.

Switching to all-day leaves out `time`, `minutes` and `busy` (20.3). An Event given a time without a
length gets `planner.default_length`.

**Undo** (after any change, Skip this one and Delete) writes back each entry the change wrote, as it
was stored, unknown fields included, or `null` for an entry the change made. Changes are synced
preference writes (section 11) and work offline like any setting.

### 20.7 On the timeline

- Timed events sit on the timeline with the blocks, clipped to each day (20.1). Events and blocks
  share one overlap layout, so neither hides the other: things that overlap sit side by side in
  columns, and where an event and a block tie for a column the event takes the left one. It was
  there first; a block is what you place around it.
- An event is drawn at least as tall as the shortest block, so its title fits. Busy time keeps its
  real length.
- All-day events sit in the day's top row (16.4), before the day's tasks without a time, on every
  view.
- An event of a connected calendar is read-only. It is never a target: drawing never starts on it, a
  task dropped over it is placed at that time as anywhere on the timeline, and it cannot be dragged.
  A press, or Enter, opens it: title, time, place, calendar.
- Your own Events open the same way, with their fields to change (20.6), and can be moved and their
  edges dragged with the block gestures (16.2): 15-minute steps, at least 15 minutes, Escape
  cancels. When the Event repeats, letting go asks All times, This time only or This and following.
  An Event cannot be dropped on the task panel or a list.
- How events look: `design-system-v1.md` section 4.2.

### 20.8 Busy only

Every connected calendar has **Show only Busy, not titles** ("Busy only"), off by default, per
device. When it is on, each event of that calendar is changed before it is stored, cached or drawn:
its title becomes "Busy", or "Free" for a free event, and its place, description and people are
dropped. The calendar's name and colour stay. The desktop does it in the main process, Android
before its repository, so no window, cache or log ever holds the title. Importing a file (20.10)
can do the same.

A calendar that is shared with you as free and busy only gives no titles. Its events read as with
Busy only, "Busy", or "Free" for a free event, whatever the setting: VFREEBUSY periods in a file or
on a CalDAV server, a Google calendar whose access is free/busy only, an Android calendar whose
access level is free/busy. Any other event without a title is "(No title)".

### 20.9 Connected calendars

- A connected calendar is a setting of the device, never synced: its id differs per device, and its
  address or sign-in is a secret.
- Kinds: a **calendar link** (an `https://` or `http://` address of an iCalendar file; `webcal://`
  is read as `https://`), a **CalDAV account** (server, user name, app password), the **device's own
  calendars** (Android's calendar provider, `CalendarContract` instances, with whatever the phone
  syncs; iOS and macOS EventKit), **Microsoft 365** and **Google** accounts with read-only
  access, a **calendar file on this computer** (an iCalendar file another program keeps up to date,
  read again when it changes; desktop), and **classic Outlook** on Windows (read through Outlook's
  own automation only while it is open, never started by Vicu; the new Outlook cannot be read this
  way). Each app offers the kinds it has built.
- The calendar's reader expands recurrence: RRULE, RDATE, EXDATE, overrides (RECURRENCE-ID) and the
  file's own time zones. Cancelled events are left out.
- **Your own answer.** Where the source tells your own answer to an invitation (the device's
  calendars, Microsoft 365, Google, classic Outlook), an event you declined is left out, and one you accepted as
  tentative or have not answered yet is tentative. A calendar link or a CalDAV account does not say
  which attendee is you, so its events are read as they are. An event is also tentative when the
  calendar marks it so: `STATUS:TENTATIVE`, a tentative availability (Android, EventKit), Microsoft's
  "show as" Tentative or Google's status tentative.
- **Microsoft 365 and classic Outlook "show as"**: Free and Working elsewhere are free (Outlook's scheduling counts both
  as available), Tentative is tentative and busy, Busy and Away are busy.
- Each calendar has: a name; **Shown** (default on; off, it is not read and counts for nothing);
  **Colour**, by default the next of `#7c6cf2`, `#0a84ff`, `#30a46c`, `#e5484d`, `#f76b15`,
  `#12a594` in the order calendars were added; **Counts as busy** (default on); **Busy only**
  (default off, 20.8).
- Calendars are read when the Plan screen opens and at most every 5 minutes per calendar while it
  stays open, and at once on a manual refresh. A calendar the device itself keeps (Android's
  provider, EventKit) is read again when it says it changed, and a calendar file when the file
  changes.
- A calendar that cannot be read keeps its last good copy on screen, says when it was last read and
  why the read failed. An error never empties it.
- Read-only: Vicu never adds, changes or deletes a calendar's events, never answers an invitation,
  and never asks for write access.

### 20.10 Importing a calendar file into Events

Once, from a file (`.ics`): a preview lists the Events it becomes, and Import writes each as a new
Event with a new id. Afterwards they are ordinary Events, synced and changeable; nothing stays linked
to the file, and importing it again makes them again. The preview can be Busy only (20.8). The
import day is the local day of the import.

Times become the importing device's local time: a time with a zone (UTC or a `TZID`) is converted at
its first occurrence; a time without a zone and an all-day date are taken as written.

**A series becomes one repeating Event** when it has one RRULE, no RDATE and no overrides
(RECURRENCE-ID), is not an all-day event of several days, its rule fits, and its first day (DTSTART)
is a day the rule gives:

| RRULE | Repeat rule |
|---|---|
| `FREQ=DAILY;INTERVAL=n`, no BY parts | `daily`, every n |
| `FREQ=DAILY;BYDAY=MO,TU,...`, weekdays without a number, INTERVAL 1 | `weekly`, every 1, on those days |
| `FREQ=WEEKLY;INTERVAL=n`, BYDAY weekdays without a number | `weekly`, every n, on those days; without BYDAY, the first day's weekday |
| `FREQ=MONTHLY;INTERVAL=n;BYMONTHDAY=d`, one d from 1 to 31 | `monthly-date`, every n, date d; without BYMONTHDAY, the first day's date |
| `FREQ=MONTHLY;INTERVAL=n;BYDAY=kXX` (k 1 to 4 or -1), or `BYDAY=XX;BYSETPOS=k` | `monthly-weekday`, every n, week k |
| `FREQ=YEARLY;INTERVAL=n`, no BY parts, or BYMONTH and BYMONTHDAY equal to the first day's | `yearly`, every n |

INTERVAL is 1 when left out and must be 1 to 99. Anything else does not fit: other BY parts
(BYHOUR, BYWEEKNO, BYYEARDAY ...), BYMONTH outside FREQ=YEARLY, several or negative BYMONTHDAY
values, a fifth weekday, BYSETPOS with weekly or with several values, WKST other than MO with an
INTERVAL above 1, any other FREQ.

- `UNTIL` gives `until`: its local day, or the day before when UNTIL has a time earlier than the
  Event's start time.
- `COUNT` gives `until`: the day of the COUNTth day the rule gives from the first day. EXDATE days
  count, as in iCalendar.
- `EXDATE` gives `skips`: the local days among the days the rule gives.
- A series whose `until` is before the import day is not imported.

**Everything else becomes single Events.** The reader expands the series, with its overrides
applied, cancelled occurrences dropped and EXDATE left out, and each occurrence becomes an Event that
does not repeat. An event without a rule is one occurrence. An occurrence is imported when it ends
after the import day begins (an event from the evening before that runs past midnight is kept, one
that ends at midnight is not) and starts on or before the 365th day after the import day.

**Fields:**

- Title: SUMMARY, trimmed; "(No title)" when there is none. Busy only: "Busy", or "Free" for a free
  event.
- A timed event: `time` is the local start (seconds dropped), `minutes` the length (end less start)
  rounded to whole minutes, at least 1 and at most 1440.
- An all-day event becomes an all-day Event. One of several days becomes an all-day Event that
  repeats daily until its last day.
- `TRANSP:TRANSPARENT` gives a timed Event `busy: false`; an all-day Event never has `busy`.
- `STATUS:CANCELLED`: not imported.
- LOCATION, DESCRIPTION, attendees, alarms and UID are not imported.

The preview and the vectors list Events by first day, all-day first, then time, then title.

### 20.11 Privacy

| Data | Where | Synced |
|---|---|---|
| Your Events (`event.<id>`: title, first day, time, length, repeat, until, skips, busy), imported ones included | the synced preferences carrier on your Vikunja server (section 11) | yes, every device of the account |
| Which calendars are connected; their addresses, user names, passwords and tokens | the device, encrypted (desktop `safeStorage`, Android Keystore) | no |
| Each calendar's choices: shown, colour, counts as busy, Busy only | the device | no |
| Calendar events | the device's memory and a last good copy on the device, already Busy only where it is on | no |
| Event titles in tasks, task caches, logs or the assistant | never: the assistant gets free time only | - |

No address, password or token is ever written to a log, the config file, the synced carrier or a
task.

### 20.12 Vectors

In `cross-app-semantics-v1.json`, run in three time zones like the other date suites:

- `planEvents`: `read` (stored values and what is written back), `list`, `days` (the days an Event
  happens on over a range, across month ends and leap years), `times` (wall-clock starts and ends
  across clock changes and midnight), `choices` (20.5 for a day), `choiceDays` (the day whose
  choices a change offers, 20.6) and `text`.
- `eventBusy`: events of several calendars, what each day shows and its busy time, `free` (16.6 with
  events and a block) and `busyOnly`.
- `eventChanges`: stored entries, a change to one occurrence, the entries written and Undo.
- `icsImport`: calendar files as lines of text, an import day and the Events made; `expectByZone`
  for times with a zone. The desktop reads them with ical.js, Android with its own reader.

---

## 21. Pro

Pro is an optional layer for people who run work they do not control: what can be done now,
promises other people made, a portfolio of initiatives, and fast views. It only adds. A device with
Pro off shows exactly what a version without Pro shows, and every device keeps Pro's data safe.

**Server checks (Vikunja 2.4.0, 2026-11-12).** `is_favorite` is per user, set by merge patch, present
in collection responses, and setting it moves `updated`. A lone `start_date` is stored with
`end_date` at the null date, survives a due-date patch, and `null` clears it. Completing a repeating
task moves a lone start date with the due date in repeat modes 0, 1 and 2. A `blocked` relation
creates the inverse `blocking`; related entries carry `done` and come with collection responses;
deleting a task removes its relations. Adding the same relation twice answers 409 (code 4008),
removing a missing one 404. A server filter on `start_date` with `filter_include_nulls` answers 400,
so availability is decided on the device. A 512 KB description is stored intact on SQLite.

### 21.1 The switch, layers and area

- **The switch** is per device (desktop `pro_enabled`, mobile the same key in its behaviour
  settings), off by default, and never on in standalone mode. It is not synced: each device decides.
- **Layers**, per device, all on while Pro is on until turned off: `availability` (start dates,
  on hold, after, sequential projects, flags, focus, estimates, repeat ends), `promises` (people,
  promises, verdicts, recaps, meetings, import), `portfolio` (initiatives, cap, readiness,
  escalations, sponsor desk, triage, logs) and `power` (Pro list conditions in the editor, columns,
  the batch inspector, the focus block, the weekly execution review).
- **The area** is the synced key `pro.area`: an array of project category ids (section 13).
  Promises and the portfolio apply to projects whose top-level project is in one of those
  categories; no area (absent, `null`, empty or unreadable) means every project. Availability
  applies everywhere. The value `"work"` means the work projects of section 22.2 instead (section
  22.8).
- **Off.** With the switch off (O1) every list, count, card, parser result, reminder and screen is
  what a version without Pro shows. Turning Pro off never writes anything (O2). Pro writes only
  `is_favorite`, a lone `start_date`, `blocked` relations, the synced keys of section 11.3 marked
  Pro, the ledger (21.7), custom-list keys of section 3.8 and device settings (O3). It never writes
  a description marker in a task or project, and never changes a due date, position or order on
  its own (a verdict with a new date moves the due date because the person chose it).
- **Others keep Pro data safe** (O4): merge patches send changed fields only, so a lone start date,
  a favourite and relations survive edits from any device; unknown synced keys, list keys and
  documents are kept (sections 10.8, 11.2).
- **Unknown shows more** (O5): a version that does not know a Pro list condition ignores it.

### 21.2 Availability

An open task is **available** when none of these reasons applies; a row shows the first one.

| Reason | When |
|---|---|
| `starts` | It has a start date (21.3) later than now. |
| `on_hold` | Its project or an ancestor is on hold (`project_status.<id>` is `"on_hold"`), or is an initiative whose ledger status is `parked` (21.10). |
| `waiting` | One of its labels is on hold (`label_status.<id>` is `"on_hold"`). |
| `after` | It is blocked by (`related_tasks.blocked`) a task that is open. The device's own copy of that task decides when it has one, else the relation's `done`. |
| `sequence` | Its project is sequential (`project_mode.<id>` is `"sequential"`) and it is not the project's first task. |
| `theirs` | It is an open promise of someone else's (21.6). |

- **Sequential first:** among the project's open tasks that are not hidden, those whose parent
  (`related_tasks.parenttask`) is not an open task of the same project are the top-level ones. They
  are sorted by the project's task order (section 12.3, positions of the project's list view); the
  first is the project's first task and shows "Next". A subtask follows its top-level ancestor in
  the project: available (sequence-wise) only under the first. `single` projects (single actions)
  and projects without a mode (parallel) have no `sequence` reason.
- **Loops.** Blocked-by relations that form a loop among open tasks (including a task blocked by
  itself) are ignored for those tasks, which are reported so the person can fix them.
- **Views:** Available (open tasks without a reason), Remaining (open tasks), All (open and the done
  tasks the list loaded). Anytime, project, label and custom-list screens offer them while the
  availability layer is on; the default is Available, per device and list.
- A done task never blocks. A hidden task is never a project's first task.

### 21.3 Start dates and blocks

- A **start date** is `start_date` when the task's dates are not a time block (section 16.1). A
  block is not a start date: a task with a block is available whatever the block's time.
- "Starts Monday" without a time stores that day's local midnight; with a time, that moment.
- **A block replaces a start date** (decision 17): placing a block writes its start to
  `start_date`. When the task has a start date later than the block's start, Pro warns before
  placing ("This task starts Mon 17 Nov. Planning it earlier replaces that date."). Removing the
  time of a block clears `start_date` and `end_date` (section 16.2), so the start date is gone too.
- Repeating tasks: the server moves a lone start date with the due date (no app code).
- **Upcoming** (Pro on) also lists, on the day it starts, each open task whose start day is after
  today ("Starts").
- A start date already set in Vikunja's web app counts the same. On first turning Pro on, the app
  says how many open tasks have one, with a way to see them.

### 21.4 Flags

A flag is the task's `is_favorite`, which is per user. Flagging writes `{ "is_favorite": true }`
only. It moves `updated`, so the "Changed" list condition (section 3.3) counts it. The Flagged list
shows open flagged tasks; Vikunja's own Favorites pseudo-project (-1) is not used.

### 21.5 People

- A **person** is a label with `label_kind.<id>` = `"person"`. Its title is the name.
- **Aliases** live in the ledger (`people.<labelId>.aliases`), added when an import or capture maps
  a name to that person (decision 32).
- **Matching a name** (`pro.personMatch`): spacing and case are ignored; the title first, then an
  alias, then a unique first name (the name's first word equals the first word of exactly one
  person's title, and the name is one word or the start of that title). Two people with that title
  or alias, or that first word, is ambiguous: no match.
- **Making a person from quick add** (`$Lalith`, section 5.5): when the task is saved, the label whose
  title equals the name (spacing and case ignored; the lowest id when there are several) becomes the
  person (`label_kind.<id>` = `"person"`); without one, a label with that title is created and
  marked. The task then gets that label and the promise like any capture. It needs the server: with
  no connection the task is saved with the `$` phrase back in its title and the app says the person
  was not made.
- **Counts over 90 days** (decision 9, `pro.personPattern`): over the local days from today back 89
  days, the person's promises of theirs closed by a final verdict in the window (delivered on time,
  late, dropped, done by you), and their `renegotiated` and `not_yet` verdicts given in the window;
  plus the open promises both ways. No score: the **pattern** is two plain sentences, "Kept 5 of 7
  on time in the last 90 days, 2 late." and "Asked for a new date twice and missed a date once."
  (counts as once, twice, N times); "No promises closed in the last 90 days." when none closed.

- **A person's page** (`pro.personPage`) splits their open promises of theirs into **promised to
  you** (no `to`, section 21.6) and **promised to others**, and each of those by group (the
  promise's `to.group`, else the lowest group label id on the task, else none): the part without a
  group first, then groups by label id; tasks by effective due day (none last), then id.

### 21.6 Promises

- A **promise** is an ordinary task with a ledger record keyed by the task id: `dir` `theirs`
  (someone promised it to you) or `mine` (you owe it to them), `person`, the optional `words` (their
  words of a clear yes), `done_when`, `initiative` (a project id), `needs` (task ids of your
  promises it waits on), `sent` and `verdicts`. The task carries the person's label, so devices
  without Pro still see who it is about.
- **Who it was promised to** is `to`: `{ "group": <labelId> }` (a group, section 21.16),
  `{ "person": <labelId> }` (another person) or `{ "text": "…" }` (anyone else, named in words).
  Read in that order: the first of `group` (a whole number above 0), `person` (the same) and
  `text` (not blank) counts; without one of them, and without `to`, it was promised to you. You
  track every promise and give its verdicts, whoever it was promised to; a version that does not
  know `to` reads the promise as promised to you. The requester is never a label on the task.
  Your own action for a group is `dir` `mine` with `person` null and `to.group`.
- **Checks** (section 21.18): `check_on` is a local day to look at the promise before it is due;
  `checked` holds when a check was made (UTC instants, added by copying a check message or by
  "Checked"); `no_check` true leaves the promise out of checks before due.
- **No stages** (decision 6): a promise is promised, then it gets a verdict.
- **Verdicts:** `delivered`, `late` (delivered after the date), `not_yet` (with an optional new
  date and blocker), `renegotiated` (a new date agreed before it was due), `dropped`, and
  `taken_over` ("I did it myself"). Final verdicts (`delivered`, `late`, `dropped`, `taken_over`)
  close the promise. A verdict has an `id`, `at` (UTC) and its fields; Undo marks it `undone: true`
  (it stays, so merging cannot bring it back).
- **What a verdict writes to the task:** a final verdict on an open task completes it with
  `{ "done": true }`; a new date sets the due date to that day, date-only, through the usual due
  change (section 16.3), unless it is already that date. `taken_over` on a done task writes nothing.
- **Misses** are the active `not_yet` verdicts, counted, never stored.
- **Effective due day:** the last active verdict's `new_due` when it is `not_yet` or
  `renegotiated`; a `not_yet` without a date asks again the day after it was given; otherwise the
  task's due day.
- **A verdict is due** (decision 10) for an open promise of theirs without a final verdict whose
  effective due day is today or earlier. Today shows these before its other tasks.
- **Ask me tomorrow:** once per effective due day, per device (`pro_verdict_snooze`:
  `{ "<taskId>": { "due", "until" } }`); not asked again until `until`.
- **Completed elsewhere:** a promise of theirs whose task is done without a final verdict is asked
  about once: "Delivered by Jan, or did you do it?" (`delivered` or `taken_over`).
- **Sent** (decision 7): copying a recap that holds the promise adds the time to `sent`. The weekly
  review counts open promises without one.
- **Confirm tasks** (decision 31): when a promise has no clear yes, the person's own task is titled
  `Confirm with <name>: <what>` and carries the person's label.
- **Waiting on** (`pro.waitingOn`): open promises of theirs and open tasks with an on-hold label,
  grouped by person (the promise's person, else the task's first person label, else none), groups
  by their earliest effective due day (none last) then label id, the group without a person last;
  tasks by effective due day (none last) then id.

### 21.7 The ledger

- One hidden carrier per account (section 10): title `Vicu Pro ledger (sync metadata — do not
  delete)`, marker `vicu-pro:v1`, search text `vicu-pro:v` (so the search does not also find the
  archive parts, `vicu-pro-archive`). Created in the Inbox only when it holds something.
- Payload:

```json
{
  "version": 1,
  "promises": { "<taskId>": { "value": { "dir": "theirs", "person": 42, "verdicts": [] }, "revision": {} } },
  "initiatives": { "<projectId>": { "value": { "rank": 1, "status": "active" }, "revision": {} } },
  "log": { "<id>": { "value": { "kind": "decision", "text": "", "at": "YYYY-MM-DD" }, "revision": {} } },
  "owed": { "<id>": { "value": { "what": "", "opened": "YYYY-MM-DD", "resolved": null }, "revision": {} } },
  "escalations": { "<id>": { "value": { "promise": 0, "a": 0, "b": null, "status": "drafted", "draft": "", "opened": "YYYY-MM-DD" }, "revision": {} } },
  "meetings": { "<id>": { "value": { "name": "", "people": [], "initiatives": [], "rhythm": null }, "revision": {} } },
  "rounds": { "<id>": { "value": { "meeting": "<id>", "at": "YYYY-MM-DD", "discussed": [], "skipped": [], "absent": [], "not_discussed": [] }, "revision": {} } },
  "people": { "<labelId>": { "value": { "aliases": [] }, "revision": {} } },
  "estimates": { "<taskId>": [45, 1794421060] },
  "settings": { "value": { "cap": 4, "cap_agreed": null, "rule_agreed_on": null, "threshold": 2 }, "revision": {} }
}
```

- Records are `{ value, revision }` (section 10.6); `"value": null` is a tombstone. Unknown fields
  are kept at every level (section 10.8). Ids of log, owed, escalation, meeting and round records
  are random strings.
- **Merge** (`pro.ledgerMerge`): per record the newer revision wins and equal revisions keep the
  server's; when both sides hold a value of the same promise, the result's `verdicts` are the union
  by `id` (an undone verdict wins over the same verdict not undone, else the winner's), sorted by
  `at` then `id`, and `sent` the sorted union. `estimates`: per task the entry with the later wall
  time (seconds) wins, equal keeps the server's; `[null, t]` clears an estimate. `settings` is one
  record. Unknown top-level fields: the union, the server's kept.
- **More fields, all optional** (sections 21.6 and 21.16 to 21.19): a promise's `to`,
  `check_on`, `checked` and `no_check`; a meeting's `label`, `sessions`, `checks` and
  `language`; a round's `kind`, `started`, `ended`, `read_back`, `score` and `recap_sent`;
  a log entry's `group`, `session`, `rank`, `task`, `shared`, `solved_in` and the kind
  `issue`; the settings `cap_off`, `check_days`, `workdays`, `note_day`, `note_sent`,
  `text_language` and `weekly_done`. A promise's `checked` is merged like `sent`: the sorted
  union of both sides. A union cannot lose a mark, so a mark that is taken back (the Undo of a
  copy) is also named in the promise's `unmarked`, itself a sorted union: a mark in `unmarked`
  is in neither `sent` nor `checked`, after every merge and for every reader.
- **Pruning:** tombstones and cleared estimates older than 90 days (section 10.6). Pro devices
  remove the promise and estimate of a task that is gone or done for 30 days.
- **A task created offline** has a temporary id until the replay creates it; its ledger keys and the
  ids in `needs`, escalations and log tasks are renamed then.
- **Archive parts** (`pro.archive`): a record closed more than 180 days ago moves to an archive part
  of the quarter it closed in: marker `vicu-pro-archive:v1`, title `Vicu Pro archive <quarter>
  (sync metadata — do not delete)`, search `vicu-pro-archive`, payload `{ "version": 1, "quarter":
  "2026-Q2", "promises": {...}, ... }` with the record collections only. The part is written first,
  then the records are tombstoned in the ledger. Closed: a promise on its final verdict's local day,
  an initiative with status `closed` on `closed_on`, a log entry of kind `unknown`, `issue`,
  `blocker`, `commitment` or `stop` on `resolved` and any other on `at`, owed decisions and escalations on `resolved`, a round on `at`.
  Meetings and people never close. A group's records move after **90 days**, not 180: a promise
  with `to`, a log entry with `group`, and every round (two groups' weekly actions would fill the
  ledger otherwise). A version from before issues closes an open issue on `at`; only versions
  with this rule run next to each other. Archive parts are read on demand (the quarterly summary), never by the person
  page.
- **Size:** the ledger's JSON stays within the 384 KiB write cap; the sync status warns from 70
  percent.

### 21.8 Recaps

- **Items** (`pro.recapText`), for a range of local days and an ordered list of people: a promise
  of theirs is **Delivered** when its final verdict, `delivered` or `late`, was given in the range;
  **Agreed** when its task was created in the range and it has no verdict; **Changed** when its last
  verdict, `not_yet` or `renegotiated`, was given in the range; else **Open** while its task is open.
  With "include what I owe", open promises of yours to those people are **I owe**. A promise is in
  one section.
- **Order:** the sections in that order; in a section by the people's order, then effective due day
  (none last), then task id.
- **Text:** `<title>, <weekday date>` (section 8's weekday date, the year only when not this year),
  a blank line when anything follows, then each section's title and its items as `- <name>: <task
  title>`: Delivered adds ` (late)`; Changed adds `, new date <weekday date>` or `, not yet`, then
  ` (<blocker>)` when there is one; the others add `, by <weekday date>` when there is a due day.
  With quotes, the promise's words follow on the next line, indented two spaces, in double quotes.
  Then `Not discussed: <names>` and `Absent: <names>` when there are any.
- **HTML:** the same, the title in `<strong>`, section titles as `<p><strong>`, items in `<ul><li>`,
  quotes as `<br><em>"…"</em>`; text escaped (`&`, `<`, `>`, `"`). Copying puts both on the
  clipboard (decision 13) and marks the promises in it as sent.

### 21.9 Meeting rounds

- A meeting (ledger `meetings`) has a name, its people in order, initiatives and a rhythm. A round
  goes through the people in any order, with your own card last (decision 12; no timer).
- **Steps** (`pro.meetingRound`): Next marks the person on screen discussed and goes to the next
  person in the order (wrapping) who is not discussed, skipped or absent; Skip marks them skipped and
  goes on; Absent marks anyone absent (and goes on when it is the person on screen); picking someone
  shows them and takes them out of skipped, absent and discussed. A name twice counts once.
- **End:** the person on screen counts as discussed. The round record holds discussed, skipped,
  absent and not discussed (everyone else), in the meeting's order, without your own card.
- Everything is written as it happens (promises, verdicts, tasks), so ending early loses nothing.

### 21.10 Portfolio

- An **initiative** is a project in the area with a ledger record: `rank`, `status` (`active`,
  `parked`, `closed`), `sponsor` and `owner` (person label ids), readiness items, `parked` (`on`,
  `reason`), `closed_on`, `log_anyway`.
- **Rank** (`pro.portfolio`): active initiatives by `rank`, then project id; shown as 1 to n. A move
  renumbers every active initiative 1 to n. Parking drops the rank; making it active again puts it
  last.
- **The cap** is the ledger setting `cap` (4 until agreed; a whole number of 1 or more), with
  `cap_agreed` `{ by, on }` when the sponsor agreed it (decision 14). At the cap, making another
  initiative active asks to park one first. The setting `cap_off` true is **no limit**
  (`pro.capOff`): nothing is ever at or over the cap, `cap` is kept for when the limit comes back,
  and rank and park work as before. A version that does not know `cap_off` keeps the cap.
- **Readiness** (`pro.readiness`, decision 16): nine items: sponsor, owner, why, done looks like,
  smallest useful step, not doing, who decides what, capacity agreed (`{ by, on }`), stop if. Text
  counts when not blank. Capturing into an initiative that is not ready asks "Log anyway?" and counts
  `log_anyway`.
- **Parked initiatives** put their tasks on hold (21.2) and leave Today, Upcoming and meetings.
- **Escalation** (decision 15, `pro.escalationDraft`): when an open promise of theirs reaches
  `threshold` misses (2 unless set) and has no escalation, a draft is made: option A is that
  promise; option B is the same person's other open promise of theirs in another initiative, the
  best-ranked first (then earliest effective due day, then lowest id). The draft text is fixed by
  the vectors; with no B it asks for help with A. It is only a draft until the person accepts it
  (status `accepted`), and `resolved` with a decision.
- **Owed decisions** (`owed`) and the **log** (`decision`, `value`, `unknown` with who to ask)
  belong to an initiative or none.

### 21.11 Weekly execution review and the focus block

- With Pro on, the weekly review (section 14.7) starts with Pro's steps for the layers that are on
  (`pro.weeklyPro`): Give verdicts (verdicts due), Send what was agreed (open promises never sent),
  Escalations and decisions (drafted or accepted escalations plus open owed decisions), Check the
  portfolio (initiatives not ready, one more when over the cap, and active initiatives with no
  available task), Note the value delivered (initiatives closed in the last 7 days without a value
  entry). A step with nothing is listed with 0. With promises on, a step **Send the weekly note**
  follows "Send what was agreed": 1 while the weekly note is due (section 21.18), else 0.
- **Marked done:** the steps marked done by hand are the setting `weekly_done`, `{ "week": "<the
  local day the week starts on>", "steps": [ids] }`; it counts only in that week (section 2.1).
- **The mirror:** over the last 7 local days, promises you took over, workdays (Monday to Friday)
  with a focus block, open tasks you hold against open promises others hold, and open confirm tasks,
  in the sentence the vectors fix.
- **The focus block** (`pro.focusBlock`): one block of 60 to 90 minutes a day for the top
  initiatives. Candidates are tasks available now in ranked initiatives (best rank first), then
  flagged tasks outside them; within that flagged first, then due day (none last), priority (high
  first), id; at most five. Its length is the candidates' estimates added up, rounded up to 15
  minutes, held between 60 and 90 (60 without estimates). A day had one when a task of a ranked
  initiative had a block of at least 60 minutes that day and is done.

### 21.12 Import and export

- **Format** `vicu-import/1`: `{ "format", "source": { "kind", "title", "date" }, "items": [...] }`.
  Item types and their fields: `promise` (`owner`, `what`, `due`, `initiative`, `in_their_words`,
  `done_when`, `needs`), `action` (`owner` "me", `what`, `due`, `for`, `initiative`), `update` (`id`
  `t-<taskId>`, or `owner` with `about`; `status` `delivered`, `late`, `not_yet`, `renegotiated`,
  `dropped`; `new_due`, `blocker`), `open_item` (`what`, `ask`, `initiative`), `decision` (`what`,
  `by`, `initiative`, `date`), `decision_needed` (`what`, `from`, `initiative`), `value` (`what`,
  `where`, `initiative`).
- **Reading** (`pro.importRead`): code fences are removed, the text between the first `{` and the
  last `}` is taken, and a comma before `}` or `]` outside a string is dropped. Not JSON, or no
  items, is "not readable". A different or missing format, an unknown type (left out), unknown
  fields (ignored), an item without `what` (left out, except updates) and dates that are not read
  are reported in fixed sentences; the rest is read. Statuses are read without case, spaces or
  hyphens (`done`, `completed` are delivered; `delayed`, `missed` not yet; `cancelled` dropped).
- **Dates** (`pro.importDates`), relative to the source date (else today): `YYYY-MM-DD` (a time
  after it is ignored), `today`, `tomorrow`, a weekday (full or three letters, optionally after
  `on`, `this` or `next`: the first such day after the reference), `next week` (Monday of next
  week, always counted from Monday: an import reads the same on every account), `end of week` (the first Friday on or after it), `end of month`, `in N days`, `in N weeks`.
- **Matching** (`pro.importMatch`): people by 21.5 (`me` is you); initiatives by project title
  (case ignored) among the area's initiatives; an update by its id among open promises, else among
  the owner's open promises by wording: the share of the `about` (or `what`) words of two or more
  letters or digits found in the promise title, at least 0.6, the highest (then the lowest id), shown
  as "check". A promise without `in_their_words` becomes a confirm task (21.6). Rows that need a
  person, a target or a status start unticked. **Not mentioned:** open promises of theirs, of people
  the import names, that no update is about.
- **Nothing changes until Add** (decision 30): tasks are created through the usual create path, then
  ledger records once they have ids (queued offline with temporary ids); updates become verdicts;
  open items become `unknown` log entries with an "Ask <name>: <what>" task; decisions and values
  log entries; decisions needed owed records. One Undo takes back the whole import.
- **Export** (`pro.exportOpen`, decision 33): open promises as `vicu-import/1` with `"kind":
  "export"` and ids `t-<taskId>`, sorted by id.
- **The Copilot prompt** is `pro.copilotPrompt` of `ai-tools-v1.json` (`pro.copilotPrompt` vectors
  here): fixed lines with placeholders; an optional block is left out when one of its placeholders
  is empty.

### 21.13 Repeat rules

- `repeat_rule.<taskId>`: `{ "until"?: "YYYY-MM-DD", "count"?: n, "catch_up"?: true }`, beside
  Vikunja's own repeat; a value without any of the three reads as none (`pro.prefs.repeatRule`).
  `count` is the occurrences left, this one included.
- **Completing** (`pro.repeatRule`): the end is reached when `count` is 1 or the next due day is
  after `until` (mode 0 adds the interval, mode 1 a month, mode 2 counts from now). Then the app
  sends `{ "repeat_after": 0, "repeat_mode": 0 }` first and `{ "done": true }` second, and removes
  the rule. Otherwise `{ "done": true }` only, with `count` lowered by one.
- **Catching up:** after the server moved the task, while its due day is before today it moves again
  (mode 0 by the interval, mode 1 by a month; never mode 2), start and end by the same amount, in one
  patch; not past `until`.
- A device without Pro keeps repeating past the end; the next Pro device that completes it applies
  the rule.
- With a repeat pattern (section 27) the next due day and each catching-up step are the pattern's,
  and at the end the pattern is removed with the rule.

### 21.14 Focus

`pro_focus` (device only, never synced): `{ "categories": [...], "projects": [...] }`. A project is
in focus when it or an ancestor is a focused project or its top-level project's category is a
focused category; the Inbox always is. The sidebar shows the projects in focus and their ancestors;
lists, counts, the palette and Quick View show tasks of projects in focus only (`pro.focus`).

### 21.15 The assistant

Pro data (promise words, verdicts, patterns, initiatives, people) reaches the assistant only while
the person turned on Pro's assistant switch (decision 20), with any configured provider. Tasks
themselves are visible to Ask as before. The prompts, schemas and Ask tools are `pro` in
`ai-tools-v1.json`.

### 21.16 Groups and their actions

- A **group** is the people who agree actions together: a leadership team, a project team. It is a
  meeting (ledger `meetings`) with a `label`: an ordinary label marked `label_kind.<id>` =
  `"group"`. The meeting's `name` is the group's name and its `people` the members, in order. A
  meeting without a label is a meeting as before. When two meetings name one label, the one with
  the lower id (compared as text) is the group. Groups are listed by name (case ignored), then id.
  Taking the mark off leaves the label and its tasks as they are.
- More fields of a group: `sessions`, the recurring meetings it holds, `[{ "id", "kind",
  "rhythm" }]` (section 21.17); `checks` false turns checks before due off for its actions;
  `language`, the language of text copied for it (section 21.19).
- An **action** of a group is a task that carries the group's label. Its **owner** is the promise's
  `person` when the promise is theirs, you when it is yours (`dir` `mine`), and nobody otherwise
  ("No owner"). An action has one owner. A task captured with a person and a group's label is that
  person's promise to the group (`to.group`, the lowest group label id when it has several),
  unless the text names who it was promised to (section 5.5); captured with a group's label and no
  person it has no promise and no owner.
- **The group's page** (`pro.groupPage`) puts every action in one part. `since` is when the group's
  last session ended (the latest `ended` of its rounds; none when it had no session) and `due` is
  the action's effective due day (section 21.6; the task's due day without a promise). Open
  actions, the first that fits: **yours** (your own promise); **overdue** (`due` on or before the
  local day of `since`); **due** (`due` today or earlier); **new** (the task was created after
  `since`); **open** (the rest). Without `since` nothing is overdue or new. Done actions are
  **done** when they were completed after `since`, or in the last 7 local days without one. Each
  part lists owners in the group's order, then other people by id, then you, then no owner; an
  owner's actions by `due` (none last), then id. Your open actions are their own part, by `due`,
  then id; open actions without an owner are also listed on their own.
- **Reliability** (`pro.reliability`), in counts, never a score: over the group's last four ended
  sessions (fewer when it had fewer; nothing without one). The window is the local days from the
  day after the fifth-last session's day (its `at`), or from the earliest of them when there are
  fewer than five, through today. Counted are the group's actions with a promise of theirs: final
  verdicts given in the window (`delivered` on time, `late`, `dropped`, `taken_over`) and open
  ones whose `due` is before today (open past due).
- **A second miss** (`pro.missIssue`): when a `not_yet` verdict brings an action of a group to the
  escalation threshold of misses (section 21.10), an issue is added to that group's list: kind
  `issue`, `group`, `task` (the action), `text` (the task's title) and `at`; not when an open
  issue of that group already names the task.
- **Decisions, open questions and issues** of a group are log entries (section 21.10) with `group`
  (the label id): kinds `decision`, `unknown` and `issue`. An issue is something to solve, not to
  do: `rank` orders the open ones (lowest first, without a rank last, then `at`, then id);
  `resolved` is the day it was solved and `solved_in` the session. A decision's `shared` holds
  when a recap with it was copied.
- **Blockers, commitments and stops** (`pro.logKinds`) are log entries with `group` too: kinds
  `blocker` (something in the way that the group has to get moved), `commitment` (what the group
  as a whole said it will reach) and `stop` (what the group agreed to stop doing). Each stays open
  until `resolved` (a local day): a blocker when it is out of the way, a commitment when it is met
  or let go, a stop when it no longer needs saying. Open ones are listed oldest first (`at`, then
  id). They hold no owner and no date: who does what is an action. A version from before these
  kinds keeps them, shows none of them, and archives them by `at`.

### 21.17 Sessions

- A **session** is one meeting of a group, of a kind: `weekly` or `standup`. Other kinds are kept
  and run as `weekly`. It is a round (ledger `rounds`) with `kind`, `started` and `ended` (UTC
  instants), `read_back` and `score`; `discussed`, `skipped` and `not_discussed` stay empty and
  `absent` holds who was not there. Its id is chosen when it starts, so what is captured in it can
  name it (`session`) before the round is written at the end.
- **Steps** (`pro.sessions`): `weekly` is actions, issues, new, read-back; `standup` is actions,
  new, read-back.
- **The actions step** goes through the group's open actions: first those that need a verdict
  (section 21.6), then the others; in `standup` only actions whose `due` is on or before the last
  day of this week (section 2.1). Each list is in the owner order of section 21.16 (the group's
  people, other people, you, no owner), then `due` (none last), then id. Nothing is stored as carried forward: an action that
  stays open is in the next session because it is still open.
- **What a session held** is worked out, not stored: the verdicts given from `started` through
  `ended` on the group's actions; the group's actions created in that time; the log entries whose
  `session` is the round, by kind (decisions, questions, issues, blockers, commitments, stops);
  the issues whose `solved_in` is the round.
- **Read-back** is the last step: the session's decisions and new actions with owner, who they were
  promised to and date, read aloud; `read_back` true records that it happened.
- **Score:** a private whole number from 1 to 10 for how useful the session was. Never copied.
- **End** writes the round. The recap (section 21.19) is for this session only; copying it adds the
  time to the round's `recap_sent`, to `sent` of the promises in it and to `shared` of its
  decisions. Undo of the copy takes those times out again.

### 21.18 Follow-ups

Everything that needs a move from you, as one list (`pro.followUps`), in this order. Nothing here
is a system notification.

1. **Verdict due:** one line per promise that needs a verdict (section 21.6), by effective due day,
   then task id. Key `verdict:<taskId>`.
2. **Check before due:** one line per owner, for their open promises of theirs on actions of a
   group (the task carries a group's label) that are due later than today, when today is on or
   after the check day: `check_days` working days (2 unless set, 0 to 10) before the effective due
   day. Left out: a promise with `no_check`, an action whose every group has `checks` false, and a
   promise with a `checked` time on or after its check day. The line holds all of that owner's
   promises that fit, by effective due day then id. Lines by their first due day, then owner id.
   Key `check:<personId>`. Copying the line's message adds the time to `checked` of each.
3. **Bring back:** one line per open promise with `check_on` today or earlier and no `checked`
   time on or after that day, unless the promise has a verdict line or is in a check line. By
   `check_on`, then task id.
   Key `bring:<taskId>`.
4. **Recap not copied:** one line per session of a group that ended in the last 14 local days
   without a `recap_sent` time, oldest first. Key `recap:<roundId>`.
5. **Weekly note:** when the setting `note_day` (1 Monday to 7 Sunday) is set: one line from the
   latest such weekday, today included, until a `note_sent` time on or after that day. Key
   `note:<that day>`.

- **Working days** (`pro.workingDays`) are the setting `workdays` (ISO weekdays; Monday to Friday
  unless set, and when the list is empty). `n` working days before a day counts back from the day
  before it; 0 is the day itself. Public holidays are not known.
- **Dismissed for today:** per device (`pro_followup_dismissed`: `{ "<key>": "<local day>" }`); a
  line is left out while today is before that day.

### 21.19 Text for other people

Recaps, agendas, messages and notes are copied into other programs, for people who do not use
Vicu. They state what happened in counts and events and never judge.

- **A document** (`pro.documents`) is `{ "title"?, "blocks" }`. A block has an optional `heading`,
  an optional `text` (a paragraph) and optional `items` (a list), written in that order. The
  title, a heading, an item and a paragraph are each one **line**: `{ "key", "params" }`. The key names a sentence in the catalog
  (`proText.<key>` on desktop, `pro_text_<key with dots as underscores>` on mobile); parameters
  are names and titles (never translated), `count` (which picks the plural form) and days
  (`{ "day": "YYYY-MM-DD" }`, written as the weekday date of section 8 in the text's language).
  The key `literal` is its parameter `text` as it is.
- **The English text** of every key is fixed by `pro.documents.messages`; each app's English
  catalog must equal it. Other languages come from translators and fall back to English per key.
- **Rendering** gives three forms. Plain text: the title, an empty line, then each block: its
  heading, its paragraph, its items as `- ` lines; an empty line between blocks. HTML: the title
  as `<p><strong>`, a heading as `<p><strong>`, items in `<ul><li>`, a paragraph as `<p>`; text
  escaped (`&`, `<`, `>`, `"`). Markdown: the title as `## `, a heading as `### `, items as
  `- `, an empty line between parts. Copying puts HTML and plain text on the clipboard.
- **Language:** the group's `language`, else the setting `text_language`, else `en`; a language
  without a catalog reads as `en`. It is separate from the language the app is shown in. The phone
  cannot read its strings in a second language yet, so for now it writes its check message in the
  language the app is shown in; the desktop and the web follow the rule.
- **The documents:** a session's **agenda** (actions due, other open actions, open issues, open
  blockers, the closing line), its **read-back** (decisions, new actions), its **recap**
  (decisions, the session's commitments and stops, new actions, delivered, changed, issues solved,
  open issues, the session's blockers, open questions, who was absent), the **check message** to
  one person (one thing as a sentence, more as a list), and the **weekly note** (per group: counts
  of actions delivered on time, late and dropped, each date that slipped, decisions, open issues,
  open blockers, actions open past their date and due in the next 7 days). The weekly note covers the
  local days from the day after the last `note_sent` (at most 14 days back, 7 without one) through
  today. Which lines each holds, and in what order, is fixed by the vectors.

### 21.20 90-day plans

A plan is a project with a start and an end. What it shows is counted from its tasks and the
verdicts given on them (`pro.plans`); no status and no progress is ever stored or worked out, and
nobody fills in a weekly reading by hand.

- **A plan** is the synced preference `project_plan.<projectId>` (section 11.3): `start` and `end`
  are local days, `group` a group's label id (section 21.16; left out for a plan of your own),
  `closed` the local day it was closed, `from` the project of the plan it carries on from. Other
  fields are kept. A new plan runs 13 weeks: its `end` is `start` plus 90 days. Plans are listed
  open ones first by `end`, then closed ones by `closed`, newest first; ties by project id.
- **Items and milestones.** The plan's **items** are the project's tasks that are no subtask of
  another task of the project, in the order the project shows them. An item's **milestones** are
  its direct subtasks; an item without subtasks is its own one milestone. What hangs under a
  milestone is not counted. Hidden tasks (section 10) are neither. A milestone is a task like any
  other, and its promise (section 21.6) is what names its owner and takes its verdicts.
- **Weeks** are blocks of seven days from `start`, whatever the week start; the last one ends on
  `end`. A plan shows 53 weeks at most.
- **A milestone's date** is its effective due day (section 21.6), the task's due day without a
  promise. It is **delivered** by a final verdict of `delivered`, `late` or `taken_over`, and
  without a final verdict when its task is done. A final `dropped` takes it out of the count.
- **A cell** (one item, one week) holds counts of facts: `due`, the milestones not dropped whose
  date is in the week; `delivered`, those delivered in the week (the final verdict's local day,
  else the task's completion day), of which `late`; `slipped`, every `not_yet` and `renegotiated`
  verdict (not undone) given in the week; `dropped`, those dropped in the week.
- **An item** holds `total` (milestones not dropped), `delivered`, `dropped`, `overdue` (open
  milestones whose date is before today), `next` (the open milestone that is due first, without a
  date last, then id) and its milestones by date (none last), then id. Its **owner** is the owner
  of its own promise (section 21.16); without one, the owner every promise of its milestones
  shares; else nobody.
- **Closing** a plan writes `closed`. It may carry the open work on: the items that are not done,
  each with its milestones that are not done, move to another project, which becomes a plan with
  `from`, the same group and 13 weeks from the day after the old `end` (from today when that has
  passed). Tasks move, so their promises and history go with them. A done milestone whose item
  moved on stays behind as an item of its own, so the closed plan still shows what it delivered.
- A plan is shown while the promises layer is on. Off, and on a version from before plans, the
  project is a project and the preference is kept.

### 21.21 1:1 topics

- A **topic** (`pro.topics`) is something to talk about with a person, not something anyone
  delivers: an open task that carries the person's label (section 21.5), has no promise (a
  tombstoned record is none) and is not a "Confirm with" task (section 21.6). It is an ordinary
  task on every device, with or without Pro; discussing it is completing it, and a topic that
  comes back every time is a repeating task.
- **Order:** dated topics by day, then the undated ones oldest first (`created`), then id. Topics
  without a date or dated up to 7 days from today are for the next 1:1 (`now`); those dated later
  wait (`later`).
- **A private label** is a label with `label_kind.<id>` = `"private"`. A topic that carries one is
  shown in the app and left out of every text copied for other people (`hidden`). A label has one
  kind, so a person or a group is never private.
- Text copied for a 1:1 names the topics for the next 1:1 after the promises.

### 21.22 Vectors

`pro` in `cross-app-semantics-v1.json`, run in three time zones: `settings`, `prefs`, `availability`,
`startVsBlock`, `ledgerMerge`, `ledgerPrune`, `archive`, `promises`, `waitingOn`, `personMatch`,
`personPattern`, `recapText`, `meetingRound`, `portfolio`, `readiness`, `escalationDraft`,
`importDates`, `importRead`, `importMatch`, `exportOpen`, `copilotPrompt`, `repeatRule`, `focus`,
`focusBlock`, `weeklyPro`, `capOff`, `ledgerMergeGroups`, `archiveGroups`, `weeklyNote`,
`workingDays`, `requester`, `groups`, `groupPage`, `reliability`, `missIssue`, `personPage`,
`sessions`, `followUps`, `documents` (the last eight read the world in `groupWorld`), `plans`,
`topics`, `logKinds` (each with a small world of its own); and `customListPro` (section 3.8). `nlp-corpus-v1.json` covers section
5.5 with cases marked `"pro": true`.

---

## 22. Work and Personal

A person who keeps work and private life in one account can look at one of them at a time. They
say what is work once: a label, and the projects that are work. Each device then has a mode,
**Personal**, **Work**, and optionally **All**: Work shows what is work, Personal shows everything
else, and All (when offered) shows everything. The feature is optional and off until turned on;
off, every list, count and screen is what a version without this section shows.

It is for focus, not for privacy: nothing is locked away, reminders still come, and search finds
everything. What work is belongs to the account and syncs through the preferences carrier (section
11); the mode belongs to the device and never syncs, so a work computer can stay in Work while the
phone stays in Personal. Other people on a shared project see nothing of it, and Vikunja knows
nothing of it.

### 22.1 Keys

- `work.label`: the id of the **work label**, a whole number above 0, or `null` (none). A value of
  another shape is no work label and is kept. A work label whose label no longer exists is no work
  label; the entry is kept, and the app that deletes the label writes `null`.
- `work.project.<projectId>`: `true` (the project is work) or `false` (it is not), or `null` (no
  entry). `<projectId>` is the server's project id, a whole number above 0. A value of another
  shape is no entry and is kept.
- There is one key per project, so two devices that mark different projects never undo each
  other's change. Entries of deleted projects are not used; the app that deletes a project may
  write `null` to its entry.
- The work label is an ordinary label in every other way: it can be put on and taken off by hand,
  and has no `label_kind` of its own (it may be a label with a kind). In Work mode its chip is
  hidden on task rows by default so every row does not repeat it (section 22.4,
  `work_mode_show_work_label`); it still shows in the task editor so it can be seen and changed.

### 22.2 Work projects

A project is **work** by its own entry, else by the entry of its nearest ancestor that has one
(walking `parent_project_id`; a parent that is not listed and a loop end the walk), else it is
not work. So marking a project marks everything below it, a subproject can be taken out with
`false`, and one below that can be put back with `true`.

- The Inbox is never work. Its own entry is not used, also not by its subprojects, which follow
  their own entry or are not work.
- Archived projects follow the same rule.
- Nothing follows from a project's category (section 13): marking every project of a category is
  a convenience an app may offer, written as one entry per top-level project of that category.

### 22.3 Work tasks

A task is **work** when its project is work or it carries the work label. Every other task is
**personal**. There is no third kind and nothing is stored on the task: moving a task to a work
project, or putting the label on it, makes it work on every device at once.

- A subtask is judged by its own project and labels, like any task.
- Hidden tasks (section 10) are never listed and are not judged.
- Routines, your own Events and connected calendars are neither work nor personal: they show in
  every mode.

### 22.4 The mode

Device settings, never synced: `work_mode_enabled` (off by default), `work_mode` (`"personal"`,
`"work"` or `"all"`; anything else parses as `"all"`), `work_mode_show_all` (off by default:
whether the switch offers **All** as a third option after **Personal** and **Work**),
`work_mode_show_work_label` (off by default: whether task rows show the work label chip while in
**Work** mode) and `pro_only_in_work` (section 22.8). The switch orders its options **Personal**,
**Work**, and (only when `work_mode_show_all` is on) **All**. The **mode in effect** is `all`
while the feature is off or the device is in standalone mode; while the feature is on, a stored
mode of `all` (or none) acts as `personal` unless `work_mode_show_all` is on. Turning
`work_mode_enabled` or `work_mode_show_all` off keeps the stored mode for the next time. Changing
the mode writes nothing but that setting.

In Work a list shows the tasks that are work, in Personal the tasks that are not, in All every
task. The mode is applied after everything else that decides what a list holds (the list's own
conditions, hidden tasks, Pro's availability view), and before counting. While the mode in effect
is Work and `work_mode_show_work_label` is off, task rows hide the work label chip (the task
editor and expanded card still show it).

- **Nested subtasks.** Where a list shows subtasks under their parent, a row under a shown row is
  shown with it, whatever it is itself, so a task never loses part of its steps. A subtask that
  passes while its parent does not is listed as that list would list it without its parent.
- **Follows the mode:** the Inbox, Today, Upcoming, Anytime, the Logbook, label and project
  screens, custom lists, the tasks of the Plan screen's list and of Plan my day, Review and the
  guided sessions (their queues, and the projects reviewed: section 22.5), every count and badge
  made from those lists, widgets, and Quick View.
- **Never follows the mode:** reminders and notifications of any kind; search and the command
  palette, which find everything and say for a task or project of the other mode which one it is
  in; routines, Events and calendars; settings; and a task opened by a link or a notification,
  which opens whatever the mode.
- **Time blocks.** On a timeline a block of the other mode stays where it is and counts as busy
  time, so nothing is planned over it; the app may draw it muted. The list beside the timeline
  follows the mode.
- **A screen opened on purpose.** A project or label screen reached while the mode hides some of
  its tasks says how many it leaves out and shows them on request, until the screen is left.
- The assistant's tools answer as the screens do: a list by the mode, a search across both.

### 22.5 The project list

In Work the project list (drawer, sidebar, and the lists of Settings that are not for marking
projects) holds the work projects; in Personal the others; in both, also every project above a
listed one, so a tree is never cut. The Inbox is always listed. All lists everything.

- A category header (section 13) shows when one of its top-level projects is listed. A category
  without any project is nobody's work yet: it shows in All and in Personal.
- Labels and custom lists are listed in every mode; what they hold follows the mode.
- Project pickers are not pinned here. An app that narrows a picker to the mode must still let
  the person reach every project from it, because moving a task is how it changes sides.

### 22.6 New tasks

A task made on a device in Work mode must not vanish from the list it was made in. So when the
person makes a task in Work mode and it would not be work (its project is not work and it does not
name the work label itself), the app adds the work label to it. This holds for every way of making
a task for the person: the composer in any view, quick entry, voice and dictation, pasted lines,
templates, drafts of the assistant the person accepts, and a new subtask.

- Personal and All add nothing, and no mode ever takes a label off or moves a task.
- A duplicate (section 15) is a copy and gets what its original has, nothing more.
- Hidden carriers and anything else an app makes for itself get nothing.
- Where the create is queued for later, the label goes with it, like any label the task names.
- With no work label set, nothing can be added: the task is made as it is, stays Personal, and the
  app says so at once with a way to see it. Settings makes clear that the Inbox cannot be a work
  project and requires a work label to work in Work mode, and warns visibly while none is chosen.

### 22.7 Marking

- A project's menu has "Work project" as a tick. A change writes the project's own entry and
  nothing else: `null` when the project would be what the person wants without an entry (its
  parent is work and they want work, or its parent is not work and they want not work), else
  `true` or `false`. Entries below it are left alone. Not offered on the Inbox.
- Settings has the work label (any label, or none) and the list of projects with their ticks.
- Marking is offered in every mode and needs the feature to be on on that device. The entries are
  kept and used by every device whatever its own switch.

### 22.8 Pro

- **Pro only in Work** (`pro_only_in_work`, per device, off by default): while it is on and the
  mode in effect is Personal, the device acts as a device with Pro off, exactly as section 21.1
  describes it (O1, O2): nothing of Pro shows and nothing is written. In Work and All, and with
  the feature off, Pro follows its own switch.
- **Pro's area** (`pro.area`, section 21.1) may be the string `"work"`: promises and the
  portfolio then apply to the work projects of section 22.2, on every device, whatever its mode
  and whether or not this feature is on there. A version that does not know the value reads it as
  no area, which is every project.

### 22.9 Server filters

The rule is decided on the device. A listing that is paged by the server (the Logbook) may add a
clause, as long as the clause never leaves out a task the mode shows:

- Work: `project in <ids>` for the work projects, or `labels = <work label>`, joined with `||`
  inside brackets when there are both. With neither, the mode shows nothing and nothing is asked.
- Personal: `project not in <ids>` for the work projects, and the device drops the tasks that
  carry the work label. Without a work project, no clause.
- The ids are every work project, the inherited ones included, in ascending order: the server
  knows no inheritance.

### 22.10 Vectors

`workMode` in `cross-app-semantics-v1.json`. `keys` gives a key and the project id it names;
`writable` a key, a value and whether an app may write it; `label` a stored value and the label id
used. `resolve` runs on `workMode.projects` (`id`, `parent`; `title` is only for the reader) with
`inboxProjectId` and gives entries and the work project ids. `classify` gives entries and the ids
of `workMode.tasks` (`project`, `labels` as label ids or `null`) that are work. `modes` and
`effective` give a stored mode or device settings and the mode; `options` gives the switch order
with and without `work_mode_show_all`; `hiddenLabel` gives the label id hidden on task rows in
each mode. `rows` gives a list in order
(`parent`: the row a task is nested under), a mode, whether the list nests, and the ids shown in
the list's order. `projectList` gives entries and, per mode, the projects listed. `newTask` gives
a mode, the work label, the work project ids and a task, with the label the app adds
(`expectAdd`) and whether the task stays Personal for want of a label. `proOnly` gives device
settings and whether Pro may show; `mark` whether the parent is work, what the person wants and
the entry written; `proArea` a value of `pro.area` and whether it means the work
projects. `clause` gives the server clause of section 22.9, and `expectEmpty` when nothing is
asked.

## 23. When choices

What the When pickers offer (the quick-add When tray and the When sheet on the phone, the When
panel and the task menu's Postpone on the desktop) is the account's choice, synced as three
preferences (section 11.3). Each one only changes what is offered: a due date is still stored by
section 1. A guided session's When step keeps its four quick choices (section 14.3).

### 23.1 Times of day (`when.times`)

- One to five entries `{"name": "Morning", "time": "09:00"}`. `name` is one to twenty characters
  (letters, digits and single spaces, no space at either end); `time` is `HH:mm`, 24-hour local
  time. No two entries share a name (ignoring case) or a time.
- Any other value (not an array, empty, more than five entries, an entry that breaks the rules
  above) acts as the default and is kept. A device writes only a value that keeps the rules, in time
  order; choosing the default writes `null`.
- Default: Morning 09:00, Noon 12:00, Afternoon 15:00, Evening 18:00, the four times both apps
  offered before.
- The pickers show them in time order as chips that say both: "Morning 9:00" (section 8 clock).
- **The morning time** is the earliest time before 12:00, and **the evening time** the latest time
  at 17:00 or later. Either can be missing. This evening, Tomorrow morning and `tonight` (section
  5.6) use them.

### 23.2 Day choices (`when.days`)

- An array of at most six choice ids, without duplicates, in the order they are shown. An id this
  version does not know is skipped, and left out when this version writes the setting. An empty
  array offers no day choices. Any other value acts as the default and is kept.
- Default: `["today", "this_evening", "tomorrow", "this_weekend", "next_week"]`.
- The choices, from today's local date and the local time now:

| Id | Label | Day | Time | Offered |
|---|---|---|---|---|
| `today` | Today | today | kept | always |
| `this_evening` | This evening | today | the evening time | while there is an evening time and now is before it |
| `tomorrow` | Tomorrow | today + 1 | kept | always |
| `tomorrow_morning` | Tomorrow morning | today + 1 | the morning time | while there is a morning time |
| `this_weekend` | This weekend | the coming Saturday; on a Saturday, the next one | kept | always |
| `next_week` | Next week | the Monday in next week (section 2.1) | kept | always |
| `in_2_days` | In 2 days | today + 2 | kept | always |
| `in_3_days` | In 3 days | today + 3 | kept | always |
| `next_month` | Next month | the same day next month; a day the month lacks is its last day | kept | always |

- "Kept" means the choice sets the day and keeps the time already picked, as the quick choices did
  before; a choice with a time sets both.
- The quick-add When tray ends with No date, which is not a day choice and is always there.

### 23.3 Move by (`when.move_by`)

- An array of at most four step ids, without duplicates, in the order shown: `1d`, `2d`, `3d`
  (days), `1w`, `2w` (weeks), `1m` (a month). An unknown id is skipped, as in 23.2; any other value
  acts as the default and is kept. Default: `["1d", "2d", "1w", "1m"]`.
- Move by is offered only for a task that has a due date, next to the day choices, and each step
  says the day it lands on ("+1 week · Fri 27"). It is never offered while a new task is entered.
- **From:** the local day of the due date, or today when that day is before today: an overdue task
  moves from today.
- **By:** days and weeks add calendar days (seven per week). A month adds one calendar month; a day
  the new month lacks becomes its last day (31 January + 1 month is 28 or 29 February).
- **Time:** a date-only due date stays date-only (23:59:59, a legacy 00:00 included); a timed one
  keeps its local clock time, also across a daylight saving change.
- The desktop's task menu has Postpone with Tomorrow and Next week (the day choices `tomorrow` and
  `next_week`, the time kept), then the Move by steps. For several selected tasks each moves from
  its own due date; a task without one is left alone by Move by.

### 23.4 Vectors

`whenChoices` in `cross-app-semantics-v1.json`, run in three time zones: `readTimes` (a stored value
and the times it gives), `readDays` and `readMoveBy` (a stored value and the ids used),
`morningEvening` (times of day and the morning and evening times), `days` (a reference time, times of
day and ids, and each offered choice's day and time), and `moveBy` (a due date, today and a step,
and the due date after). `nlp-corpus-v1.json` covers section 5.6.

## 24. Making a task a subtask

A person can put a task that already exists under another task, and take it out again. Both use
Vikunja's `subtask` relation: `PUT tasks/{parent}/relations` with `relation_kind: "subtask"` and the
task as `other_task_id` (the server adds the `parenttask` relation on the task itself), and
`DELETE tasks/{parent}/relations/subtask/{task}`. The two tasks need not share a project; the person
needs write access to the parent. The server refuses a change that would make a loop.

### 24.1 Attaching one task

- **One parent.** In Vicu a task has at most one parent. Attaching it first adds the new parent, then
  removes every other parent it had. Adding first means that a refusal leaves the task as it was.
- **Refused before anything is sent:** the parent is the task itself (`self`); the parent is already
  its only parent (`already`); the parent is below the task, so the task would end up below itself
  (`cycle`: walk up from the parent through the parents; a loop in the data ends the walk). When the
  new parent is one of several parents, nothing is added and the others are removed.
- **Project.** When the parent is in another project, the task moves to the parent's project, where a
  new subtask would be made. When the parent's project is not known, the task stays. Its own
  subtasks stay its subtasks and stay where they are, as with any project move.
- **Order.** No position is written. A task that moves into the parent's project gets position 0
  there, which is no position (section 19.1), so it comes after the subtasks that have one; a task
  already in that project keeps its position.
- **Undo** puts back what was sent: it deletes the new relation (when one was added), adds the old
  parents back, and moves the task back to its project (when it moved).

### 24.2 Several tasks

Several selected tasks go under one parent, each as in 24.1, in the order of the selection. A
selected task below another selected task keeps its parent and goes along with it (`kept`). A task
that is refused is skipped and the others still go; the person is told how many were not moved.

### 24.3 Which tasks are offered as the parent

Open tasks that are not hidden (section 10), are in a project the person can write to, are not one
of the tasks being attached or below one of them, and are not already the only parent of every task
being attached. With nothing typed, only tasks of the first task's project are offered. A search
matches a part of the title, ignoring case, in every project; tasks of the first task's project come
first, then the others in the order they are listed.

"Add existing task" under a parent offers the other way round: open tasks that are not hidden, are
in a project the person can write to, and could go under the parent by 24.1 (not the parent, not
above it, not already under it alone). Nothing typed offers the parent's project; a search, every
project with the parent's first.

### 24.4 Removing a task from its parent

"Remove from parent" deletes the relation between that parent and the task. The task stays in its
project with its own subtasks and is listed as a task of its own. Undo adds the relation back.

### 24.5 Offline and the write gate

Each relation change is one request on the parent through the task write gate, like Pro's After
(section 21.2): queued offline as `add-relation` or `remove-relation` with kind `subtask`, a queued
add and removal of the same relation cancel each other, and a 404 on a removal or a 409 on an add
counts as done. The project move is an ordinary task update. A task or parent that exists only on
this device is related once its create has reached the server.

### 24.6 Where it is offered

- **Desktop:** "Make subtask of..." in a task's context menu (one task or a selection) and in the open
  card's More menu; "Add existing task" under the open card's subtasks; "Remove from parent" in a
  subtask's menu in the card and in the task menu of a task that has a parent. Dragging a row onto
  the middle of another row makes it that row's subtask: the row under the pointer is outlined and
  the dragged chip says whose subtask it becomes; the top and bottom quarter of a row still reorder,
  and never make a subtask, also where the order does not let the row go there (section 12.4).
  A subtask dragged out from under its parent is taken out of it as in 24.4: in the open card, a
  subtask let go outside the card (a drop inside still reorders, and a lone subtask can be dragged
  too); in a list that shows subtasks under their parent, a subtask row let go on a place in the
  list (the edge of a row, a section header or a section's end), where it is then placed as any
  task dropped there would be. A drop among its sibling rows or beside the list changes nothing.
  While the drop would take it out, the dragged chip says "Out of" and the parent's title.
- **Mobile:** "Make subtask of..." in a task's long-press menu and the task sheet, "Remove from
  parent" where a task shows its parent. While a subtask is held in the task sheet, a drop zone
  takes the place of the Complete button; letting go over it takes the subtask out of the parent as
  in 24.4 and leaves the order as it was before the drag. The list does not scroll on its own while
  the finger is over the zone.
- **Both:** dragging a subtask out needs write access to the parent, and it shows the same message
  with Undo as "Remove from parent".

### 24.7 Vectors

`subtaskAttach` in `cross-app-semantics-v1.json`. `world` holds each task's parents and project
(a vector's own `world` replaces it). `plan`: a task and a parent, and the plan (`add`, `remove`,
`project`) or the refusal. `selection`: several tasks and a parent, and the plans, `kept` and
`refused`. `undo`: a plan and the project the task came from, and what Undo sends. `candidates`:
tasks with their title and project (`done` and `hidden` when true), the writable projects, the tasks
being attached and the search, and the ids offered in order; `candidates.children` the same for
"Add existing task", with the parent instead of the tasks being attached.

---

## 25. Standalone lists

A project can be marked as a **standalone list** (for packing lists, shopping lists, reference
checklists, and other collections whose tasks should not spill into passive views). Nothing leaves a
standalone list unless explicitly pulled out by a due date, a time block, a reminder, a tag, or a
custom list that asks for it. The setting belongs to the account and syncs through the preferences
carrier (section 11); Vikunja still sees an ordinary project and tasks, so sharing works unchanged.

### 25.1 Keys

- `standalone.project.<projectId>`: `true` (standalone list) or `false` (normal), or `null` (no
  entry). `<projectId>` is the server's project id, a whole number above 0. A value of another shape
  is no entry and is kept.
- Entries of deleted projects are not used; the app that deletes a project writes `null` to its
  entry.

### 25.2 Standalone projects

A project is a **standalone list** by its own entry, else by the entry of its nearest ancestor that
has one (walking `parent_project_id`; a parent that is not listed and a loop end the walk), else it
is normal (`false`). So marking a project marks every subproject below it, a subproject can be
opted back out with `false`, and one below that can be marked standalone again with `true`.

- The Inbox is never a standalone list. Its own entry is not used, also not by its subprojects,
  which follow their own entry or are normal. Marking is not offered on the Inbox.
- Archived projects follow the same rule.
- **Marking:** toggling "Standalone list" writes the project's own entry and nothing else: `null`
  when the project would be what the person wants without an entry (`want === parentIsStandalone`),
  else `true` or `false`. Entries below it are left alone.

### 25.3 Where tasks show

- **Always shown:**
  - the project's own screen (and the sidebar / drawer, where standalone projects display a muted
    eye-off indicator);
  - **Today** and **Upcoming** whenever a task has a due date or time block;
  - **reminders and notifications** of any kind (task reminders, location reminders, daily summary
    due-today counts);
  - **Tag views** (a task carrying a label always shows under that label).
- **Hidden from:**
  - **Anytime** (and Anytime widgets / Quick View);
  - **Logbook** (excluded on the server with `project not in <ids>`, combined with any Work and
    Personal clause using `&&`, and filtered on the device);
  - **Review** (excluded from Due, All, and review badge counts);
  - **Search**, **Quick Find**, and **Command Palette tasks** (the standalone project itself remains
    searchable as a project destination in Command Palette);
  - **Plan** unscheduled task lists and Plan my day (time blocks stay on the timeline);
  - **Guided organizing** queues;
  - **AI Assistant** general task lists and searches (unless inspecting that specific project or
    filtering by label);
  - **Custom lists** (and Quick View / Custom List widgets), **except** when the list explicitly
    pulls the task in:
    1. `project_ids` is non-empty, `project_filter_mode` is not `"exclude"`, and `project_ids`
       contains `task.project_id` (or, when `include_subprojects` is `true`, an active ancestor of
       `task.project_id`); or
    2. `label_ids` is non-empty (filtering by a label includes tagged tasks from standalone lists);
       or
    3. `rule` is a valid rule containing a positive term (`=` or `in`) on `labels`, `project`, or
       `project_id`.
- **Nested subtasks:** where a list nests subtasks under their parent, a row under a shown row stays
  shown with it; a subtask in a standalone project that matches a shown view (such as Today or a Tag
  view) is listed as that view lists a task without its parent.

### 25.4 Completed rollup and Uncheck all

- A standalone list shows the folded **Completed** row on its project screen whenever its rolled-up
  completed count is above 0 (section 12.6), even while `projects.show_done` is off, because its
  completed tasks are hidden from the Logbook.
- **Section rollup:** for a project `P`, its rolled-up project ids are `P` together with every
  non-archived descendant reachable by following `parent_project_id` down from `P` (cycle-safe,
  sorted ascending). Both the **Completed** row and **Uncheck all** operate across these rolled-up
  project ids, excluding hidden metadata tasks (section 10.1), completed subtasks of uncompleted
  parents (section 12.6), and respecting Work and Personal mode (section 22).
- **Uncheck all:** offered on any project when its rolled-up completed count is above 0 (in the
  project menu and on the Completed row header). After confirmation showing the count, it reopens
  every rolled-up non-metadata done task eligible for the Completed row (`{ "done": false }`)
  sequentially through the app's write gate.

### 25.5 Vectors

`standaloneProjects` in `cross-app-semantics-v1.json`. `keys` gives a key and the project id it
names; `writable` a key, a value and whether an app may write it; `resolve` runs on
`standaloneProjects.projects` (`id`, `parent`, `archived` optional) with `inboxProjectId` and gives
entries and the standalone project ids; `mark` gives `parentIsStandalone`, `want` and the entry
written; `descendants` gives a project id and its rolled-up active project ids (self + active
descendants); `logbookClause` gives standalone ids and an optional Work/Personal clause and the
combined server clause; `customListAllows` gives standalone ids, a task's `project_id`, a custom
list filter and whether the task is allowed by the standalone rule.

---

## 26. Label order

How labels are ordered in the sidebar / drawer, Settings, and label pickers (the project page's
label filter bar keeps its own alphabetical order, section 17.2). Vikunja has no position field on
labels, so the order syncs per account through the preferences carrier (section 11).

### 26.1 Keys and orders

- `label_order`: `"title"` (the default, written as `null`), `"title_desc"`, `"newest"`, `"oldest"`,
  or `"manual"`. Any other value acts as `"title"` and is kept.
- `label_order.manual`: an array of distinct positive whole label ids (`[12, 4, 9]`), or `null`.
  When read, duplicates and entries that are not positive whole numbers are ignored; a non-array
  acts as empty and is kept. Apps write only distinct positive whole ids (never negative offline
  temporary ids), or `null` when cleared.

| Key | Order |
|---|---|
| `title` (default) | By title, A to Z |
| `title_desc` | By title, Z to A |
| `newest` | Most recently created first |
| `oldest` | Oldest created first |
| `manual` | In the order of `label_order.manual`, then any remaining labels by `title` (A to Z) |

### 26.2 Comparing labels

- Titles are compared lowercased (Unicode lowercase without locale rules), by UTF-16 code units
  (same rule as sections 12.2 and 17.2).
- Created dates are compared as parsed instants, never as strings. A missing, empty, null-date
  (`0001-01-01T00:00:00Z`) or unreadable `created` date comes last in both `newest` and `oldest`.
- Every order ends with the label `id` ascending (lower first), so equal rows land in the same place
  on every device.
- In `manual`, labels whose ids appear in `label_order.manual` come first in that order (ignoring
  ids that name no label); every other label follows by `title` ascending and then `id` ascending.

### 26.3 Dragging and migration

- Only in `manual` order can label rows be dragged (in the sidebar / drawer and in Settings). Move
  up and Move down actions follow the same rule.
- Reordering writes `label_order.manual` with the new order of positive label ids.
- **One-time migration (section 11.5):** on mobile, a device with a non-empty local drawer label
  order from an earlier version moves it once after its first successful read of the carrier when
  the carrier has no `label_order` entry, writing `label_order = "manual"` and `label_order.manual`
  with its positive ids, and clears the local store.

### 26.4 Vectors

`labelOrder` in `cross-app-semantics-v1.json`. `labels` gives labels (`id`, `title`, `created` as a
UTC instant, the null date, unreadable or `null`). `sort` gives an `order`, optional `manual` ids
and the expected ids. `readOrder` and `readManual` test reading stored preference values. `writable`
tests which key/value pairs may be written. `drag` gives an order and whether label rows can be
dragged.

---

## 27. Repeat patterns

Vikunja repeats a task by a number of seconds or by a month. A **repeat pattern** adds the days
people name: every weekday, Monday and Thursday, the first Monday, the last working day, the 31st.
It is free (not part of Pro) and belongs to the person who set it.

### 27.1 The pattern

`repeat_pattern.<taskId>` in the synced preferences (section 11.3). An object with a `kind` and
`every`, a whole number from 1 to 99 (left out, it reads as 1). Weekdays are numbered 0 (Sunday) to
6 (Saturday), as in section 20.4.

| `kind` | Other fields | Days |
|---|---|---|
| `weekly` | `days`: one or more weekdays | those weekdays, in every `every`th week. Weeks start on Monday, whatever the week start of section 2.1 |
| `monthly-date` | `date`: 1 to 31, or -1 | that date, or with -1 the last day, in every `every`th month. **A month without the date uses its last day**, unlike an Event (section 20.4) |
| `monthly-weekday` | `week`: 1 to 4, or -1; `weekday` | the `week`th such weekday of the month, or with -1 the last one, in every `every`th month |
| `monthly-working` | `day`: 1 or -1 | the month's first or last day from Monday to Friday, in every `every`th month. Public holidays are not known |

Written with every field of its kind, `every` included, `days` sorted and each once. A value of
another kind or outside these values is no pattern: it is not used and is kept as it is.

### 27.2 Vikunja's own repeat beside it

The task's `repeat_after` and `repeat_mode` always hold a plain repeat, so the task still reopens
when it is completed by something that does not know the pattern:

| Pattern | `repeat_after` | `repeat_mode` |
|---|---|---|
| `weekly` on one day | `every` weeks | 0 |
| `weekly` on more days, every week | a day | 0 |
| `weekly` on more days, every `every` weeks | `every` weeks | 0 |
| any monthly kind, every month | 0 | 1 |
| any monthly kind, every `every` months | `every` x 30 days | 0 |

- `weekly` on one day, and `monthly-date` 1 to 28 every month, are what Vikunja does by itself: no
  pattern is written for them (`plain` in the vectors), only the plain repeat, and the due date is
  put on the day. Monthly on the 29th to the 31st is written, because Vikunja runs over into the
  next month where a month is shorter.
- **A pattern applies only while the task holds exactly the plain repeat of this table.** A repeat
  changed or removed elsewhere (Vikunja's web app, an older Vicu) therefore wins, and the pattern
  is left unused. Setting a repeat without a pattern, or removing the repeat, writes `null` when an
  entry is there.

### 27.3 Its days

- **First day** from a day: the earliest day of the pattern on or after it, `every` left out of
  account. Picking a pattern moves the due date to the first day from the due day (today for a task
  without one) at the same time of day, when the due day is not one of its days.
- **Next day** after a day: the earliest later day of the pattern in a week or month that is a
  multiple of `every` from that day's own week or month. From a due date put off to 4 January,
  "last working day" gives 29 January.

### 27.4 Completing

When a pattern applies and the task has a due date, completing sends the next dates in one patch
instead of `{ "done": true }`:

- The **next due** is the next day after the due day, at the same wall-clock time. For `weekly` it
  is moved on until its moment is after now, as Vikunja does with its own daily and weekly repeats;
  the monthly kinds take one step, as Vikunja's monthly does (Pro's catching up, section 21.13,
  moves them on).
- `start_date`, `end_date` and reminders without `relative_to` move by the same number of days, at
  the same wall-clock time. `reminders` is sent, whole, only when the task has such a reminder; the
  server moves the relative ones.
- The task is read first and the rule of section 7.5 decides whether this occurrence is still to be
  completed. The dates are counted from the task as just read, with the fields of the patch over it
  (a due date changed offline together with the completion counts). A queued completion is queued as
  `{ "done": true }` and gets its dates when it is sent.
- A task without a due date, and one that does not repeat any more, is completed as always.
- Undo puts the dates back, as for any repeating task.

Someone who completes the task in Vikunja's web app, or another member of a shared project, gets the
plain repeat. The pattern takes over again at the next completion in Vicu by the person who set it.

### 27.5 Words

The plain English of a pattern, for the assistant and the vectors (`text`): `every weekday`,
`every week on Monday and Thursday`, `every week on Mon, Wed and Fri` (more than two days), `every 2
weeks on weekdays`, `every month on the 31st`, `every month on the last day`, `every month on the
first Monday`, `every 2 months on the last working day`. Days are named Monday first, Sunday last.
The apps show their own catalog's words.

The short name on a chip or a row: "Weekdays"; "Mon, Thu"; "First Monday"; "Last working day";
"Last day of the month"; "Monthly" for a date every month. With a longer interval the sentence:
"Every 2 months on the 15th".

### 27.6 Picking

- The quick list: Daily, Every weekday, Weekly, Monthly, Last working day, Yearly, Custom.
- Custom: a week has its days (one at least, and a Weekdays shortcut), a month has Date, Day of week
  and Working day. A line says what it comes to, with the first three dates, and says so when the due
  date moves.
- Repeating from the completion is not offered for months and for more than one weekday.
- A pattern picked on a task made offline waits on the device and is written once the task has its
  id.

### 27.7 Vectors

`repeatPatterns` in `cross-app-semantics-v1.json`, run in three time zones: `read` (a stored value
and the pattern, or `null`), `repeat` (a pattern's plain repeat and `plain`), `applies`, `first`,
`next`, `complete` (a task in local times, `now` and the patch, or `null` for an ordinary
completion), `rule` and `catchUp` (with Pro's rule of section 21.13) and `text`.

---

## 28. Text in the reader's language

The apps are written in English and show the language the person chose where their catalog has
the text (`docs/translating.md`). Some text is written by the rules of this contract, and the
vectors pin its English. This section says how that text reaches a reader of another language.

### 28.1 The rule

- A rule gives the **parts** of what it says: a step's id and its count, a number of days and its
  unit, the fields of a project's health, a repeat's kind and days. Where the text is shown, the
  app writes the sentence from its own catalog, in the language shown.
- The English of this contract and of the vectors stays the rule's own text: the vectors compare
  it, an assistant model is sent it, and it is what a catalog's English must equal. Each app has
  a test that writes the vectors' cases from its English catalog and compares, so the English a
  reader sees is the pinned English.
- Another language comes from translators and falls back to English per sentence. No vector
  depends on a translation.
- A list of names is written the way the language shown writes lists; English keeps the forms of
  this contract ("Mon, Thu", "Maya, Sam and you").
- A day of the month is an ordinal in English ("the 15th") and the plain number in every other
  language; the sentence around it is the translator's.

### 28.2 What follows the language shown

- The date words of 8.2: "Today", "Yesterday", "Tomorrow", "{n} days ago". Weekday and month
  names, the order of a date and the clock keep following the system's region (8.1).
- Guided organizing (section 14): the health line, how long ago, "Added {ago}", the weekly
  review's step titles, and the titles and details of Ask's agenda.
- Ask's starters (assistant contract 5.7).
- What an Event's repeat says and the choices offered for it (section 20), a routine's history
  line (6.11), the line that folds the routines on Today (6.10), the names of the When choices
  and of Move by (section 23), a location reminder's label ("Arrive: Home", 11.7), a reminder's
  place line on the phone ("Arriving at Home"), and the texts of section 9 that name people
  ("Visible to ...", "Assigned to ...", the comment count).
- The problems of a custom list's rule (3.5).
- Any other text an app writes for the person who uses it.

### 28.3 What stays English

- What is written to the server or to a synced document: the titles and markers of hidden
  carriers, a task title Vicu writes ("Confirm with ..."), the name an imported list or Event is
  given, the draft of an escalation.
- What is sent to an assistant model, a starter excepted: it is sent as it is shown.
- The quick-add syntax, and the names of the times of day until the person changes them
  (section 23): they are synced values and words the parser reads.
- Text for other people has a language of its own (21.19).
- Logs, and the details copied for a bug report.
