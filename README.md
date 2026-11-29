# Vicu

**From a thought to done, on every device.** Vicu is a calm, fast task manager for your own [Vikunja](https://vikunja.io/) server. Catch a task from any app in two seconds, plan your day in Today, and pick up on your phone where your desktop left off.

**[vicutodo.app](https://vicutodo.app/)** · [Download for desktop](https://github.com/rendyhd/Vicu/releases/latest) · [Vicu for Android and iOS](https://github.com/rendyhd/Vicu-Mobile) · [Vicu web (Docker)](#vicu-in-a-browser) · [What's new](https://vicutodo.app/whats-new/) · [Guide](https://vicutodo.app/guide/)

[![Website](https://img.shields.io/badge/website-vicutodo.app-ee9a4d)](https://vicutodo.app/)
![License](https://img.shields.io/badge/license-MIT-blue)
![Platform](https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20%7C%20Linux%20%7C%20Docker-lightgrey)
[![Ko-fi](https://img.shields.io/badge/support-Ko--fi-ff5e5b?logo=ko-fi&logoColor=white)](https://ko-fi.com/rendyhd)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="site/assets/img/screens/desktop-today-dark.webp">
  <img alt="Vicu on the desktop, showing Today" src="site/assets/img/screens/desktop-today.webp">
</picture>

## Get Vicu

| Platform | Get it |
|----------|--------|
| Windows 10 or 11 (x64) | [Installer (`.exe`)](https://github.com/rendyhd/Vicu/releases/latest) |
| macOS 13 or later (Apple Silicon) | [`.dmg`](https://github.com/rendyhd/Vicu/releases/latest), signed and notarized |
| Linux (x64, arm64) | [AppImage](https://github.com/rendyhd/Vicu/releases/latest) |
| iPhone and iPad (iOS 17 or later) | [TestFlight public beta](https://testflight.apple.com/join/c6wuvXrH) |
| Android 8 or later | [Google Play beta](https://github.com/rendyhd/Vicu-Mobile#download) or the [APK](https://github.com/rendyhd/Vicu-Mobile/releases/latest) |
| A browser, where you cannot install an app | [Vicu web](#vicu-in-a-browser): `ghcr.io/rendyhd/vicu-web`, a container you host next to your Vikunja (x64, arm64) |

You need a [Vikunja](https://vikunja.io/) **2.4.0 or newer** server you can reach: your own or [Vikunja Cloud](https://vikunja.cloud/). Vicu has no server or account of its own and collects nothing. Desktop builds check for updates every 12 hours; what changed is on [What's new](https://vicutodo.app/whats-new/).

## How it works

Organized around when, not where. No boards and no Gantt charts: a task lands in your **Inbox**, gets a day, and ends up in the **Logbook**. Projects and labels are there when you need them.

| List | What it shows |
|------|---------------|
| **Inbox** | Where new tasks land, from a hotkey, your voice, a widget or a share |
| **Today** | Due today, an Overdue section for what slipped, and today's routines |
| **Upcoming** | Everything from tomorrow on, grouped by day |
| **Anytime** | Your open backlog: every task outside the Inbox |
| **Logbook** | What you finished, grouped by the day you did it |

The days follow your own calendar and roll over at midnight. The desktop and mobile apps read your tasks by one shared set of rules ([`docs/cross-app-semantics-v1.md`](docs/cross-app-semantics-v1.md)) and share one design system, so a due date, a custom list or a task order means the same thing everywhere.

## Capture

- **Quick Entry** (`Alt+Shift+V`, `Cmd+Shift+Space` on macOS) floats over any app. Type, press Enter, and it is gone. Hold a modifier and press the arrow keys to switch project; add notes below the title.
- **Quick View** (`Alt+Shift+B`, `Cmd+Shift+B` on macOS) shows any list, smart or custom, to check off and edit without switching windows.
- **Hold + and say it.** Your words appear as you speak, with the date, project and labels picked out. Let go to add it. A voice shortcut works too: hold to talk, tap to keep listening (macOS and Windows).
- **Lands where you are**: added in a project it goes to that project, in Today it is due today.
- **Paste a list** (`Ctrl+V`) and every line becomes a task. `Ctrl+N` opens the composer.
- **Obsidian and browser links**: `Ctrl+L` in Quick Entry links the active Obsidian note (through the [Local REST API](https://github.com/coddingtonbear/obsidian-local-rest-api) and [Advanced URI](https://github.com/Vinzent03/obsidian-advanced-uri) plugins; the link survives renames) or browser tab (a bundled extension for Chrome, Edge, Brave, Vivaldi, Chromium and Firefox). Each has ask, always and off modes.
- **Works offline**: whatever you capture without a connection is sent once you are back.

Quick Entry and Quick View are off until you turn them on in **Settings, Quick Entry / View**, where you can also record your own hotkeys.

## Type it the way you think

Dates, times, projects, labels, priority, repeats and places are read as you type, highlighted, and shown as chips you can remove. Everything else is the title.

| Token | Examples |
|-------|----------|
| Days and dates | `tomorrow`, `friday`, `next Monday`, `in 3 days`, `jan 15`, `10/15` |
| Times | `3pm`, `at 14:00`, `in 2 hours` |
| Length | `at 3pm for 30m`, `at 9am for 2 hours` (a time block) |
| Due today | `Buy milk !` |
| Projects, labels | `#work`, `#"side project"`, `@errand`, `@"grocery list"` |
| Priority | `p1`–`p4`, `!urgent`, `!high`, `!medium`, `!low` |
| Repeats | `every friday`, `every 3 days`, `daily` (as the last word) |
| Places | `when I get home`, `when I leave work` |

Prefer Vikunja's syntax? Switch to `*label` and `+project` in **Settings, General, Task Parser**. Desktop and mobile share one parser and one test corpus; the full rules are in [`shared-parser-spec.md`](shared-parser-spec.md).

## The assistant

Optional, on the AI model you choose: OpenAI, Anthropic, Google Gemini, OpenRouter, any OpenAI-compatible server, or a model on your own machine with Ollama or Open WebUI. It is off until you set it up, requests go straight from your device to your provider, and Vicu shows what each feature sends before you agree ([how it works](docs/ai-assistant.md)).

- **Smart dictation**: keep talking, and each pause turns into task cards you check before anything is added. Say "make the first one Friday" and the cards follow.
- **Brain dump**: ramble or type for as long as you like, then Organize sorts it into tasks, in your projects or in new ones.
- **Notes to tasks**: turn text, PDFs and photos of pages into a plan of tasks, with owners.
- **Ask** (`Ctrl+J`): "What is overdue in Work?" Short answers, and any change comes as a card you apply or decline, with Undo. Turn on the microphone and just talk.
- **Break into steps** on any task, and suggestions in guided organizing and Plan my day.
- **Speech on your computer**: download a speech model and your voice is recognized on the device, offline.

## Organize

- **Areas and projects**: top-level areas with projects inside, progress rings and open counts. One project menu everywhere (sidebar, right-click, page header, Settings). Drag to nest or reorder, with Undo.
- **Sections** split a project into groups with their own headers and counts.
- **Custom lists**: your own views by project, label, due window (with or without overdue), priority, reminders, recent changes, assignee or unread comments, or a rule in Vikunja's filter syntax (`done = false && priority > 2`), sorted by one field and then another. Vikunja's saved filters come in as lists. They sync, so the phone shows the same lists, and Quick View can show any of them.
- **Labels** with colours, always-readable chips and a page each. Drag a task onto one to apply it.
- **Routines**: habits next to your tasks, once or several times a day, with a history calendar, CSV export and sharing with someone you already share a project with. Today shows the ones due now. Never overdue.
- **Project review**: step through your projects on a cadence to keep them current, one project at a time with its health ("7 open · 4 untouched for 30+ days · 1 overdue") and its next step.
- **Guided organizing**: sort the Inbox, overdue tasks or tasks that have waited for months one card at a time, with the keyboard, then Undo all if you change your mind. A weekly review checklist takes you through it in GTD order. With the assistant set up, each card comes with a suggestion you confirm ([how it works](docs/guided-organizing.md)).
- **Work and Personal**: one account for both. Mark your work projects or a work label, then switch a device between All, Work and Personal ([how it works](docs/guide/work-and-personal.md)).
- **Task order** per project: due date, priority, title, newest, oldest or manual. Subprojects follow their parent. Finished tasks can show at the end of a project.
- **Find anything**: quick find as you type (`Ctrl+F`), Search through finished tasks too, and a command palette (`Ctrl+Shift+P`) for every list and action.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="site/assets/img/screens/desktop-list-editor-dark.webp">
  <img alt="Building a custom list" src="site/assets/img/screens/desktop-list-editor.webp">
</picture>

## Plan your day

The Plan screen is optional (Settings, Pro, Plan; it works with Pro on or off). Your tasks sit beside a timeline for the day, three days or the week ([how it works](docs/planner.md)).

- **Time blocks**: drop a task on a time, drag its edges, or type `tomorrow at 3pm for 30m`. A block is the task's own start and end date, so the phone, Vikunja's web app and other clients see it too. **Fit** gives the day's tasks without a time the next free slots.
- **Plan my day**: from leftovers to a finished day in four steps. Nothing is placed until you accept, and Undo all puts it back. With the assistant set up it suggests times and lengths. An evening notification can offer it for tomorrow.
- **Your own events**, one-off or repeating, synced to every device. Move and resize them like blocks; a repeating one asks which times you mean.
- **Connected calendars**, read only and kept on that device: a calendar link (ICS), CalDAV, Microsoft 365, Google, Mac calendars (through macOS, no sign-in in Vicu), classic Outlook on Windows, or a calendar file that Vicu reads again whenever it changes. Busy only shows the time without titles. Plan my day counts them as busy time.
- **Import a calendar file** into your own events, with one Undo.

## Working with tasks

- **One When panel** for every date: type "next friday 9am", pick a quick choice, or move through the calendar with the keyboard.
- **A second to change your mind**: a finished task stays for five seconds, then collapses. One Undo covers a run of them.
- **Notes, checklists and subtasks**, rich text and links, pasted images and attachments. Type or paste Markdown and it becomes formatting. Pictures open in a viewer, and long notes fold.
- **Subtasks in order**: drag them, sort them, find one, add an existing task, or make any task a subtask by dropping it on another.
- **Duplicate** a task with everything on it (`Ctrl+D`), or save it as a **template** with its notes, labels, reminders and subtasks. Templates sync.
- **Repeating tasks** on any interval; Undo puts the dates back.
- **Several at once**: select tasks to schedule, move, label, assign, complete or delete them together.
- **Drag and drop** to reorder, move to a project or apply a label.

## Vicu Pro

Optional tools for people who lead work with others, built in and free like the rest. Pro is off until you turn it on in **Settings, Pro**, you choose the parts you want, and with it off Vicu is exactly as before. Turning it off writes nothing; turning it on again finds everything where it was, on your own server.

- **Know what you can do now**: Available, Remaining and All on your lists, and each row says why a task waits (a start date, another task, a step-by-step project, on hold). Start dates (`starts monday`), flags (`!flag`), estimates (`~30m`) and Focus.
- **Promises and people**: mark a label as a person, then `Jan: send the deck friday` is Jan's promise to you and `for Jan: ...` yours to Jan. Verdicts when they are due, Waiting on, a page per person with a 1:1 agenda and topics, groups with sessions, recaps and Follow-ups, 90-day plans, and an import of what Microsoft 365 Copilot found in your notes or mail.
- **Portfolio**: initiatives with a cap, a rank and parking, readiness, escalations when a promise slips twice, request triage and a Sponsor desk with a one-pager.
- **Power tools**: Pro conditions and grouping in custom lists, a sortable table with the columns you choose, an inspector for a selection (`Ctrl+I`), estimates and a focus block in Plan my day, a weekly execution review and a quarterly impact summary.

The phone app has the parts you need on the go. [What Pro does](docs/pro.md) · [the Pro pages of the guide](https://vicutodo.app/guide/pro/).

## Reminders and sharing

- **Reminders** at a set time or relative to a date, and a **default reminder** for every new dated task.
- **Location reminders**: "Call mom when I get home." Pick a place your phone saved and the phone reminds you when you arrive or leave. Where a place is never leaves the phone.
- **Daily summary** of what is overdue, due today and coming up, at the times you choose.
- **Share a project** with people on your server to view, edit or manage it. Sharing a project shares its subprojects.
- **Assign and comment**: see who is on a task, talk in a thread beside your list (`Ctrl+Shift+C`), mention people with `@`, and follow a task.
- **Lists for shared work**: Assigned to me, Waiting on others, Unread comments, Changed this week.

If you share nothing, none of this shows. With an API token sign-in, give the token the permissions for comments, assignees and sharing; Vicu tells you which one is missing.

## Sync and offline

- **Works offline**: create, edit, complete and comment; changes wait in a queue and go out in order when you are back. The app also starts offline with your last lists.
- **No overwrites**: Vicu sends only what you changed, so an edit on your computer never undoes one from your phone.
- **Settings that follow you**: your Inbox, week start, When choices, task orders, project categories, custom lists, templates, events, places and location reminders are the same on every device.
- **Nothing in between**: your data goes only to your Vikunja server. No account, no analytics, no ads.

**Hidden tasks.** Vikunja has no place for an app's own data, so Vicu keeps custom lists, routines and synced settings in tasks it marks done and hides everywhere. You may see them in other Vikunja apps (for example "Vicu preferences (sync metadata — do not delete)"); leave them in place.

## Look and feel

- Native on each system: Snap Layouts and Mica on Windows 11, traffic lights and a translucent sidebar on macOS, its own window controls on Linux. A tray icon, and a start at login if you want one.
- Light, dark or system, with every colour pair checked for readable contrast. Compact or comfortable rows.
- Arrange the sidebar: hide the lists you do not use and put the rest in your own order. In a narrow window it becomes a drawer.
- In your language where a translation exists (a Dutch one is under way); the rest is in English. [Translating Vicu](docs/translating.md).
- Motion with a purpose: a task opens into its card and closes back into its row. With reduced motion, all of it becomes a plain fade.
- Accessible: one clear focus ring, real menus and dialogs, screen-reader announcements and Windows contrast themes. Priority shows without colour: one to three bars, and a square for urgent.

## Keyboard shortcuts

`Ctrl` is `Cmd` on macOS. Every shortcut can be changed in **Settings, Keyboard Shortcuts**.

| Shortcut | Action |
|----------|--------|
| `Alt+Shift+V` (`Cmd+Shift+Space`) | Quick Entry, from any app |
| `Alt+Shift+B` (`Cmd+Shift+B`) | Quick View, from any app |
| `Ctrl+N` / `Ctrl+V` | New task / new task from the clipboard |
| `Ctrl+F` / `Ctrl+Shift+P` | Quick find / command palette |
| `Up` / `Down`, `Enter` | Move between tasks, open one |
| `Space` | Complete the focused task and move to the next |
| `Ctrl+T` | Due today |
| `Alt+Shift+Up/Down` | Move a task up or down |
| `Ctrl+D` | Duplicate the selected tasks |
| `Ctrl+Shift+C` | Comments |
| `Ctrl+J` | Ask Vicu (with the assistant set up) |
| `Ctrl+\` | Show or hide the sidebar |
| `Ctrl+L` | Link the Obsidian note or browser tab (Quick Entry) |
| `F5` | Refresh from the server |

## Install and set up

- **Windows**: the build is not code-signed, so SmartScreen may ask you to confirm with **More info, Run anyway**.
- **macOS**: open the `.dmg` and drag **Vicu** into **Applications**.
- **Linux**: `chmod +x Vicu-*.AppImage`, then run it. On Wayland, accept the GlobalShortcuts consent dialog if one appears; if the hotkeys still fail, Settings shows commands to bind in your desktop's keyboard settings. On GNOME the tray needs the **AppIndicator and KStatusNotifierItem Support** extension. Obsidian detection and voice input are not available on Linux.

Then enter your server URL, sign in with a username and password (with two-factor), single sign-on (OpenID Connect) or an API token, and pick your Inbox project (if another device already chose one, Vicu suggests it). If your identity provider signs you in with a passkey (Pocket ID, for example), choose "Sign in through your browser": add `http://127.0.0.1:47823/vicu/oidc-callback` once as a redirect (callback) URL of the Vikunja client at the provider, since passkeys don't work in Vicu's own sign-in window on macOS and Linux. Turn on Quick Entry in Settings. `VICU_USER_DATA_DIR=<folder>` runs Vicu with a separate, throwaway profile.

## Vicu in a browser

**Vicu web** is the desktop app's main window as a website, for a computer where you cannot or may not install an app. You host it yourself as a small container next to your Vikunja server and open it in a desktop browser. There is no public Vicu web address.

It has the lists, projects, the Plan screen with your own Events, routines, custom lists, comments, sharing, guided sessions and Pro, on the same account as your other devices. It needs a connection (nothing is kept for later), and it leaves out what needs a program on the computer: the assistant and voice input, connected calendars, Quick Entry and Quick View, the browser and Obsidian links. Reminders are browser notifications while a Vicu tab is open. It is made for desktop browsers; on a phone, use the [phone app](https://github.com/rendyhd/Vicu-Mobile).

The image is `ghcr.io/rendyhd/vicu-web`, for x64 and arm64, built and published by GitHub Actions ([`web-image.yml`](.github/workflows/web-image.yml)):

| Tag | What it is |
|-----|------------|
| `latest` | The newest stable release |
| `3.0`, `3.0.0` | A version line, or one exact release |
| `edge` | The newest commit on `main`, for testing |

```bash
docker run -d --name vicu-web -p 8080:8080 -e VIKUNJA_URL=http://vikunja:3456 ghcr.io/rendyhd/vicu-web:latest
```

Or with Docker Compose, next to a Vikunja on the same Docker network:

```yaml
services:
  vicu:
    image: ghcr.io/rendyhd/vicu-web:latest
    restart: unless-stopped
    ports:
      - "127.0.0.1:8080:8080"   # your reverse proxy (TLS) goes in front
    environment:
      VIKUNJA_URL: http://vikunja:3456   # how this container reaches Vikunja
      VICU_MAX_UPLOAD: 25m               # the largest attachment
```

| Variable | Default | Meaning |
|----------|---------|---------|
| `VIKUNJA_URL` | `http://vikunja:3456` | Where the container reaches Vikunja: scheme, host and port, no path. An internal address is fine; browsers never see it. |
| `VICU_MAX_UPLOAD` | `25m` | The largest attachment the proxy lets through. Keep it at or above Vikunja's own limit. |

The container serves the app and passes `/api/` on to Vikunja, so the app and the API share one address, which must be the root of a host name (not a path such as `/vicu/`). Put your reverse proxy with TLS in front. The container listens on 8080 as an unprivileged user, answers `GET /healthz`, and can run with a read-only file system (the compose files show how). Two compose files to start from:

- [`docker-compose.example.yml`](docker/web/docker-compose.example.yml): Vicu web and a new Vikunja together.
- [`docker-compose.traefik.example.yml`](docker/web/docker-compose.traefik.example.yml): Vicu web next to a Vikunja you already run, behind Traefik.

To sign in with single sign-on, add `https://<your vicu address>/auth/openid/<provider key>` to the redirect addresses of the Vikunja client at your identity provider. Hosting, TLS, sign-in and what is kept in the browser are covered in [`docs/web.md`](docs/web.md); what it is like to use is in the [guide](https://vicutodo.app/guide/web/).

## Building from source

Electron, React, TypeScript and Tailwind CSS. Node.js 22.12 or newer.

```bash
npm install
```

```bash
npm run dev
```

`npm run dev:web` runs Vicu web with hot reload and `npm run build:web` builds it (`docker build -f docker/web/Dockerfile -t vicu-web .` makes the image; CI builds and publishes it on every push to `main` and every release tag). `npm test` runs the tests, `npm run verify` runs typecheck, tests and a build (before every commit), and `npm run dist` / `dist:mac` / `dist:linux` packages the app. The architecture and conventions are in [`CLAUDE.md`](CLAUDE.md), the rules shared with the mobile app in [`docs/cross-app-semantics-v1.md`](docs/cross-app-semantics-v1.md) and [`docs/design-system-v1.md`](docs/design-system-v1.md), release notes in [`docs/releases/`](docs/releases/) (also on the website's [What's new](https://vicutodo.app/whats-new/)), and the website in [`site/`](site/).

Found a bug or have an idea? [Open an issue](https://github.com/rendyhd/Vicu/issues).

## See also

- **[vicutodo.app](https://vicutodo.app/)**: the tour, with screenshots of desktop and mobile
- **[The guide](https://vicutodo.app/guide/)**: how everything works, from the first sign-in to Vicu Pro
- **[What's new](https://vicutodo.app/whats-new/)**: what changed in each release
- **[Vicu for Android and iOS](https://github.com/rendyhd/Vicu-Mobile)**: Vicu on your phone, iPhone and iPad
- **[vikunja-quick-entry](https://github.com/rendyhd/vikunja-quick-entry)**: a lightweight tray app with only Quick Entry and Quick View
- **[Vikunja](https://vikunja.io/)**: the open-source backend that powers Vicu
- **[Translating Vicu](docs/translating.md)**: add your language or improve one

## Support Vicu

Vicu is free and open source, with no ads, no account and no paid tier (Vicu Pro is free too). If it helps you, you can [support it on Ko-fi](https://ko-fi.com/rendyhd).

## License

[MIT](LICENSE)
