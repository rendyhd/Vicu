#!/usr/bin/env node
// The Vicu web part of a GitHub release (.github/workflows/release.yml, create-release job).
//
// For a v* tag it writes, into --out:
//   notes.md                             the release notes with a "Vicu web" section: the image and
//                                        its tags, and the compose files attached to the release
//   vicu-web-docker-compose.yml          docker/web/docker-compose.example.yml
//   vicu-web-docker-compose.traefik.yml  docker/web/docker-compose.traefik.example.yml
// The compose files name the image of this release: the version line (3.0) for a stable release,
// which web-image.yml moves to it, or the exact version for a pre-release, which only gets its own.
//
//   node scripts/release-web.mjs --tag v3.0.0 --prerelease false \
//     --image ghcr.io/rendyhd/vicu-web --repo rendyhd/Vicu --out <dir> [--notes docs/releases/v3.0.0.md]
//
// Without --notes (a tag without a notes file) notes.md holds only the section, and the workflow lets
// GitHub generate the rest.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')

export const COMPOSE_FILES = [
  { from: 'docker/web/docker-compose.example.yml', to: 'vicu-web-docker-compose.yml' },
  { from: 'docker/web/docker-compose.traefik.example.yml', to: 'vicu-web-docker-compose.traefik.yml' },
]

/** The version, its line and the tag the compose files use. */
export function imageTags(tag, prerelease) {
  const version = tag.replace(/^v/, '')
  const plain = /^(\d+)\.(\d+)\.\d+$/.exec(version)
  const stable = !prerelease && plain !== null
  const line = plain ? `${plain[1]}.${plain[2]}` : null
  return { version, line, stable, composeTag: stable ? line : version }
}

/** A compose file as attached to the release: this release's image, the attached file's name. */
export function releaseCompose(text, { from, to }, image, composeTag) {
  const base = from.split('/').pop()
  const lines = text.split('\n')
  const out = []
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    // "Or build it from a checkout" and its commented build block only work inside the repository.
    if (/^\s*# Or build it from a checkout/.test(line)) {
      while (i + 1 < lines.length && /^\s*#\s+(build:|context:|dockerfile:)/.test(lines[i + 1])) i++
      continue
    }
    out.push(line)
  }
  let result = out.join('\n')
  const imageLine = new RegExp(`(image:\\s*)${escape(image)}:[\\w.-]+`, 'g')
  if (!imageLine.test(result)) throw new Error(`${from} does not name ${image}`)
  result = result.replace(imageLine, `$1${image}:${composeTag}`)
  return result.split(base).join(to)
}

/** The "Vicu web" section of the release notes. */
export function webSection({ tag, prerelease, image, repo }) {
  const { version, line, stable } = imageTags(tag, prerelease)
  const moved = stable
    ? `\`${line}\` and \`latest\` point at it too.`
    : `It is a pre-release, so \`latest\`${line ? ` and \`${line}\`` : ''} stay on the last stable release.`
  return [
    '### Vicu web',
    '',
    `Vicu in a browser, as a container next to your Vikunja server, for x64 and arm64. ${moved}`,
    '',
    '```',
    `docker pull ${image}:${version}`,
    '```',
    '',
    'Two compose files are attached to this release:',
    '',
    '- `vicu-web-docker-compose.yml` starts Vicu web together with a new Vikunja server.',
    '- `vicu-web-docker-compose.traefik.yml` adds Vicu web next to a Vikunja you already run, behind Traefik.',
    '',
    `Setting it up, from HTTPS to single sign-on: [docs/web.md](https://github.com/${repo}/blob/${tag}/docs/web.md).`,
    '',
  ].join('\n')
}

/** The notes with the section before the closing lists ("Issues and pull requests closed", "Changelog"), else at the end. */
export function notesWithWeb(notes, section) {
  if (notes === null || notes.trim() === '') return section
  if (/^#{2,3} Vicu web\s*$/m.test(notes)) return notes
  const tail = /^(#{2,3} Issues and pull requests closed|## Changelog)\b/m.exec(notes)
  if (!tail) return `${notes.replace(/\s*$/, '')}\n\n${section}`
  const before = notes.slice(0, tail.index).replace(/\s*$/, '')
  return `${before}\n\n${section}\n${notes.slice(tail.index)}`
}

function escape(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function args(argv) {
  const out = {}
  for (let i = 0; i < argv.length; i += 2) {
    if (!argv[i].startsWith('--')) throw new Error(`unexpected argument ${argv[i]}`)
    out[argv[i].slice(2)] = argv[i + 1]
  }
  for (const key of ['tag', 'prerelease', 'image', 'repo', 'out']) {
    if (!out[key]) throw new Error(`--${key} is required`)
  }
  return out
}

function main() {
  const a = args(process.argv.slice(2))
  const prerelease = a.prerelease === 'true'
  const { composeTag } = imageTags(a.tag, prerelease)
  mkdirSync(a.out, { recursive: true })
  for (const file of COMPOSE_FILES) {
    const text = readFileSync(join(ROOT, file.from), 'utf8')
    writeFileSync(join(a.out, file.to), releaseCompose(text, file, a.image, composeTag))
  }
  const notes = a.notes ? readFileSync(a.notes, 'utf8') : null
  writeFileSync(join(a.out, 'notes.md'), notesWithWeb(notes, webSection({ ...a, prerelease })))
  console.log(`Vicu web: ${a.image}:${composeTag} in ${COMPOSE_FILES.map((f) => f.to).join(', ')}`)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main()
