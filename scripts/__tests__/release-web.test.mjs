import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { COMPOSE_FILES, imageTags, notesWithWeb, releaseCompose, webSection } from '../release-web.mjs'

const ROOT = resolve(__dirname, '..', '..')
const IMAGE = 'ghcr.io/rendyhd/vicu-web'
const REPO = 'rendyhd/Vicu'

describe('imageTags', () => {
  it('points a stable release at its version line', () => {
    expect(imageTags('v3.0.0', false)).toEqual({ version: '3.0.0', line: '3.0', stable: true, composeTag: '3.0' })
  })
  it('points a pre-release at its own version', () => {
    expect(imageTags('v3.0.0', true).composeTag).toBe('3.0.0')
    expect(imageTags('v3.1.0-beta.1', false)).toMatchObject({ version: '3.1.0-beta.1', stable: false, composeTag: '3.1.0-beta.1' })
  })
})

describe('releaseCompose', () => {
  for (const file of COMPOSE_FILES) {
    const text = readFileSync(join(ROOT, file.from), 'utf8')
    it(`writes ${file.to} with this release's image`, () => {
      const out = releaseCompose(text, file, IMAGE, '3.0')
      expect(out).toContain(`image: ${IMAGE}:3.0`)
      expect(out).not.toContain(':latest')
      expect(out).not.toMatch(/context:|dockerfile:|build it from a checkout/)
      expect(out).not.toContain(file.from.split('/').pop())
      if (text.includes('docker compose -f')) expect(out).toContain(`docker compose -f ${file.to}`)
    })
  }
  it('refuses a file that does not name the image', () => {
    expect(() => releaseCompose('services: {}\n', COMPOSE_FILES[0], IMAGE, '3.0')).toThrow(/does not name/)
  })
})

describe('notes', () => {
  const stable = webSection({ tag: 'v3.0.0', prerelease: false, image: IMAGE, repo: REPO })
  const pre = webSection({ tag: 'v3.0.0', prerelease: true, image: IMAGE, repo: REPO })

  it('names the image, its tags and the compose files', () => {
    expect(stable).toContain(`docker pull ${IMAGE}:3.0.0`)
    expect(stable).toContain('`3.0` and `latest` point at it too.')
    expect(stable).toContain('vicu-web-docker-compose.yml')
    expect(stable).toContain('vicu-web-docker-compose.traefik.yml')
    expect(stable).toContain(`https://github.com/${REPO}/blob/v3.0.0/docs/web.md`)
    expect(pre).toContain('stay on the last stable release')
  })

  it('goes before the closing lists, else at the end', () => {
    const notes = '# Vicu 3.0.0\n\n### Fixes\n\n- One.\n\n### Issues and pull requests closed\n\n- #1\n\n## Changelog\n\n- abc\n'
    const out = notesWithWeb(notes, stable)
    expect(out.indexOf('### Vicu web')).toBeGreaterThan(out.indexOf('- One.'))
    expect(out.indexOf('### Vicu web')).toBeLessThan(out.indexOf('### Issues and pull requests closed'))
    expect(notesWithWeb('# Vicu\n\n- One.\n', stable)).toMatch(/- One\.\n\n### Vicu web/)
    expect(notesWithWeb(null, stable)).toBe(stable)
  })

  it('leaves notes that already have the section alone', () => {
    const notes = '# Vicu\n\n### Vicu web\n\nAlready here.\n'
    expect(notesWithWeb(notes, stable)).toBe(notes)
  })
})
