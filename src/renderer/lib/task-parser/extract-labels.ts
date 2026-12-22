import type { ParsedToken } from './types'

const FULLWIDTH_PREFIX: Record<string, string> = {
  '@': '＠',
  '*': '＊',
}

function prefixPattern(prefix: string): string {
  const escaped = prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const fw = FULLWIDTH_PREFIX[prefix]
  return fw ? `(?:${escaped}|${fw})` : escaped
}

/**
 * Extract labels from input text using the given prefix (@ for Todoist, * for Vikunja).
 * Supports quoted labels: @"multi word label", unquoted: @shopping, and full-width prefixes (＠ / ＊).
 */
export function extractLabels(
  input: string,
  prefix: string,
  consumed: Array<{ start: number; end: number }>,
): { labels: string[]; tokens: ParsedToken[] } {
  const labels: string[] = []
  const tokens: ParsedToken[] = []

  const pat = prefixPattern(prefix)

  // Quoted labels: @"multi word label" or @'multi word label'
  const quotedRe = new RegExp(
    `(?:^|(?<=[\\s\\u4E00-\\u9FFF，。！？；：、（）【】「」]))${pat}(["'])(.+?)\\1`,
    'g',
  )
  let match: RegExpExecArray | null
  while ((match = quotedRe.exec(input)) !== null) {
    const label = match[2].trim()
    if (label) {
      labels.push(label)
      const start = match.index
      const end = start + match[0].length
      consumed.push({ start, end })
      tokens.push({
        type: 'label',
        start,
        end,
        value: label,
        raw: match[0],
      })
    }
  }

  // Unquoted labels: @word (must start after whitespace, CJK, Chinese punctuation, or start of string)
  const unquotedRe = new RegExp(
    `(?:^|(?<=[\\s\\u4E00-\\u9FFF，。！？；：、（）【】「」]))${pat}(\\p{L}[\\p{L}\\p{M}\\p{N}_-]*)`,
    'gu',
  )
  while ((match = unquotedRe.exec(input)) !== null) {
    const start = match.index
    const end = start + match[0].length
    // Skip if overlapping with already consumed region
    if (consumed.some((c) => start < c.end && end > c.start)) continue
    const label = match[1]
    labels.push(label)
    consumed.push({ start, end })
    tokens.push({
      type: 'label',
      start,
      end,
      value: label,
      raw: match[0],
    })
  }

  return { labels, tokens }
}
