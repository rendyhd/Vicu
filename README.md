# Vicu

**A calm, fast task manager for [Vikunja](https://vikunja.io/), on Windows, macOS, Linux, Android, iPhone, iPad and in your browser.** Catch a task from any app in two seconds, plan your day in Today, and pick up on your phone where your desktop left off.

**[Website](https://vicutodo.app/)** · **[Download](#get-vicu)** · [Guide](https://vicutodo.app/guide/) · [What's new](https://vicutodo.app/whats-new/) · [Phone app](https://github.com/rendyhd/Vicu-Mobile)

[![License](https://img.shields.io/badge/license-MIT-blue)](LICENSE)
![Platforms](https://img.shields.io/badge/platforms-Windows%20%7C%20macOS%20%7C%20Linux%20%7C%20Android%20%7C%20iOS%20%7C%20web-lightgrey)
[![Ko-fi](https://img.shields.io/badge/support-Ko--fi-ff5e5b?logo=ko-fi&logoColor=white)](https://ko-fi.com/rendyhd)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="site/assets/img/screens/desktop-today-dark.webp">
  <img alt="Today in Vicu on the desktop, with overdue tasks first and then today's, grouped by project" src="site/assets/img/screens/desktop-today.webp">
</picture>

## Get Vicu

| Platform | Get it |
|----------|--------|
| **Windows** 10 or 11 (x64) | [Installer](https://github.com/rendyhd/Vicu/releases/latest) |
| **macOS** 13 or later (Apple Silicon) | [Disk image](https://github.com/rendyhd/Vicu/releases/latest), signed and notarized |
| **Linux** (x64, arm64) | [AppImage](https://github.com/rendyhd/Vicu/releases/latest) |
| **iPhone and iPad** (iOS 17 or later) | [App Store](https://apps.apple.com/us/app/vicu-tasks/id6824149978) |
| **Android** 8 or later | [Google Play](https://play.google.com/store/apps/details?id=com.rendyhd.vicu) or [APK](https://github.com/rendyhd/Vicu-Mobile/releases/latest) |
| **A browser** | [Vicu web](#vicu-in-a-browser), a container you host yourself (x64, arm64) |

You need a Vikunja server, version **2.4.0 or newer**: your own or [Vikunja Cloud](https://vikunja.cloud/). Enter its address, sign in with a password, single sign-on or an API token, and pick your Inbox.

The Windows build is not code-signed, so SmartScreen may ask you to confirm. For that, Linux shortcuts and tray icons, and passkeys, see [Getting started](https://vicutodo.app/guide/getting-started/).

## What you get

A task lands in your **Inbox**, gets a day, shows up in **Today** or **Upcoming**, and ends in the **Logbook**. Projects and labels are there when you need them.

- **[Capture from anywhere](https://vicutodo.app/guide/capture/).** Quick Entry floats over any app (`Alt+Shift+V`, or `Cmd+Shift+Space` on a Mac). Or hold + and say it.
- **[Type it the way you think](https://vicutodo.app/guide/quick-add/).** `Call Ana tomorrow 3pm @call !high` sets the date, label and priority as you type.
- **[Organize](https://vicutodo.app/guide/projects/).** Projects, sections, labels, templates, [routines](https://vicutodo.app/guide/routines/) and [custom lists](https://vicutodo.app/guide/custom-lists/) you build yourself.
- **[Plan your day](https://vicutodo.app/guide/plan/).** Put tasks on a timeline beside your [calendars](https://vicutodo.app/guide/calendars/).
- **[Stay on top](https://vicutodo.app/guide/review/).** Sort the Inbox one card at a time, and review your projects every week.
- **[Work together](https://vicutodo.app/guide/collaboration/).** Share projects, assign tasks, and talk in comments.
- **[Use an assistant](https://vicutodo.app/guide/assistant/), if you want one.** Talk, and get tasks back to check. It runs on the AI model you choose, also one on your own machine.
- **[Vicu Pro](https://vicutodo.app/guide/pro/).** Optional tools for people who lead work with others. Free, and off until you turn it on.
- **[Work offline](https://vicutodo.app/guide/sync/).** The desktop and phone apps send your changes when you are back, and only what you changed.

Vicu has no server or account of its own, no analytics and no ads. Your data goes to your Vikunja server, and to a service such as an AI provider or a calendar only if you connect one.

> [!NOTE]
> Vikunja has no place for an app's own settings, so Vicu keeps them in tasks it marks done and hides. You may see them in other Vikunja apps ("Vicu preferences (sync metadata — do not delete)"). Leave them in place.

## Vicu in a browser

Vicu web is the desktop app's main window as a website, for a computer where you cannot install an app. You host it next to your Vikunja server; there is no public address.

```bash
docker run -d --name vicu-web -p 8080:8080 -e VIKUNJA_URL=http://vikunja:3456 ghcr.io/rendyhd/vicu-web:latest
```

`VIKUNJA_URL` is where the container reaches Vikunja. Put your reverse proxy with HTTPS in front.

- Compose files: [with a new Vikunja](docker/web/docker-compose.example.yml), or [next to yours, behind Traefik](docker/web/docker-compose.traefik.example.yml)
- [Hosting guide](docs/web.md): tags, settings, HTTPS and single sign-on
- [What it is like to use](https://vicutodo.app/guide/web/): it needs a connection, and leaves out the assistant, connected calendars and Quick Entry

## Build from source

Electron, React, TypeScript and Tailwind CSS. You need Node.js 22.12 or newer.

```bash
npm install
npm run dev
```

| Command | What it does |
|---------|--------------|
| `npm run dev:web` | Runs Vicu web with hot reload |
| `npm run verify` | Type check, tests and a build; run it before every commit |
| `npm run dist`, `dist:mac`, `dist:linux` | Packages the app |

Set `VICU_USER_DATA_DIR=<folder>` to run Vicu with a separate profile. The architecture and conventions are in [`CLAUDE.md`](CLAUDE.md), and the rules shared with the phone app in [`docs/cross-app-semantics-v1.md`](docs/cross-app-semantics-v1.md).

## Help out

- [Report a bug or share an idea](https://github.com/rendyhd/Vicu/issues)
- [Translate Vicu](docs/translating.md): it speaks English, Russian and Simplified Chinese, and Dutch in part
- [Support it on Ko-fi](https://ko-fi.com/rendyhd): Vicu is free, with no paid tier

Only want Quick Entry and Quick View? Try [vikunja-quick-entry](https://github.com/rendyhd/vikunja-quick-entry), a small tray app.

[MIT licensed](LICENSE). Vicu is an independent app, not made by the Vikunja team.
