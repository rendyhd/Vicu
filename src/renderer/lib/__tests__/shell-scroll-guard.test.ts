import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'
import { describe, expect, it } from 'vitest'

// Guard against the app shell scrolling on focus/scrollIntoView:
// - `overflow: hidden` creates a scroll container that Chromium scrolls when a focused element
//   (such as an uncontained `sr-only` radio input) or `scrollIntoView()` lands outside 100vh/100vw.
// - Layout shells use `overflow-clip` instead (not a scroll container).
// - Scroll containers and `<label>` wrappers around `sr-only` inputs establish `position: relative`
//   so `position: absolute` (`.sr-only`) stays inside its own scroll flow and control.

const renderer = resolve(__dirname, '..', '..')

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return entry.name === '__tests__' ? [] : sourceFiles(path)
    return entry.name.endsWith('.tsx') && !entry.name.endsWith('.test.tsx') ? [path] : []
  })
}

const posix = (path: string) => relative(renderer, path).split(sep).join('/')

/**
 * Finds `<input ... className="...sr-only...">` elements whose nearest enclosing `<label ...>`
 * opening tag does not include the `relative` positioning class.
 */
function findUncontainedSrOnlyInputs(file: string, source: string): string[] {
  const findings: string[] = []
  const inputRe = /<input\b[\s\S]*?\/>/g
  for (const match of source.matchAll(inputRe)) {
    const inputTag = match[0]
    if (!/\bsr-only\b/.test(inputTag)) continue
    const before = source.slice(0, match.index)
    const lastLabelOpen = before.lastIndexOf('<label')
    const lastLabelClose = before.lastIndexOf('</label>')
    const line = before.split('\n').length
    if (lastLabelOpen === -1 || lastLabelClose > lastLabelOpen) {
      findings.push(`${file}:${line} sr-only <input> is not inside a <label>`)
      continue
    }
    // Opening <label ...> tag ends at the first `>` outside braces/quotes before the <input>.
    const labelStart = before.slice(lastLabelOpen)
    const openEnd = findTagEnd(labelStart)
    const labelOpenTag = openEnd === -1 ? labelStart : labelStart.slice(0, openEnd + 1)
    if (!/\brelative\b/.test(labelOpenTag)) {
      findings.push(`${file}:${line} <label> around sr-only <input> is missing \`relative\``)
    }
  }
  return findings
}

function findTagEnd(tag: string): number {
  let depth = 0
  let quote: string | null = null
  for (let i = 0; i < tag.length; i++) {
    const ch = tag[i]
    if (quote) {
      if (ch === '\\') i++
      else if (ch === quote) quote = null
      continue
    }
    if (ch === '"' || ch === "'" || ch === '`') quote = ch
    else if (ch === '{') depth++
    else if (ch === '}') depth = Math.max(0, depth - 1)
    else if (ch === '>' && depth === 0) return i
  }
  return -1
}

describe('shell scroll and sr-only containment guard', () => {
  const hiddenCls = ['overflow', 'hidden'].join('-')

  it('uses overflow-clip (not overflow-hidden) on main layout shells', () => {
    const shellFiles = [
      'components/layout/AppShell.tsx',
      'components/layout/ContentArea.tsx',
      'components/comments/CommentsPane.tsx',
      'components/ai/AskPane.tsx',
    ]
    for (const rel of shellFiles) {
      const text = readFileSync(resolve(renderer, rel), 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '')
      expect(text, `${rel} should use overflow-clip instead of ${hiddenCls}`).not.toContain(hiddenCls)
      expect(text, `${rel} should clip overflow with overflow-clip`).toContain('overflow-clip')
    }
  })

  it('marks primary scroll containers relative so sr-only descendants cannot escape to AppShell', () => {
    const checks: Array<{ file: string; pattern: RegExp }> = [
      { file: 'components/layout/ReadingScroll.tsx', pattern: /relative[^`'"]*overflow-y-auto/ },
      { file: 'components/layout/Sidebar.tsx', pattern: /relative[^`'"]*overflow-y-auto/ },
      { file: 'components/comments/CommentsPane.tsx', pattern: /relative[^`'"]*overflow-y-auto/ },
      { file: 'components/guided/GuidedParts.tsx', pattern: /relative[^`'"]*overflow-y-auto/ },
      { file: 'views/pro/ProjectPlanView.tsx', pattern: /relative[^`'"]*overflow-x-auto/ },
    ]
    for (const { file, pattern } of checks) {
      const text = readFileSync(resolve(renderer, file), 'utf8')
      expect(text, `${file} scroll container should have \`relative\``).toMatch(pattern)
    }
  })

  it('wraps every sr-only <input> in a positioned <label>', () => {
    const findings = sourceFiles(renderer).flatMap((path) =>
      findUncontainedSrOnlyInputs(posix(path), readFileSync(path, 'utf8')),
    )
    expect(findings).toEqual([])
  })

  it('flags a label missing relative around an sr-only input', () => {
    const bad = `
      <label className={cn('flex cursor-pointer', active ? 'a' : 'b')}>
        <input type="radio" className="sr-only" />
        Option
      </label>
    `
    expect(findUncontainedSrOnlyInputs('probe.tsx', bad)).toHaveLength(1)

    const good = `
      <label className={cn('relative flex cursor-pointer', active ? 'a' : 'b')}>
        <input type="radio" className="sr-only" />
        Option
      </label>
    `
    expect(findUncontainedSrOnlyInputs('probe.tsx', good)).toEqual([])
  })
})
