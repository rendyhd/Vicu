/**
 * Which addresses the notes and the comments make links of (description format, "Markdown input",
 * inline rules 4 and 6; cross-app semantics 9.5). Import-free; vicu-android has the same rules as
 * `MarkdownInput.markdownHref` and `MarkdownInput.bareUrl`.
 */

/** A link destination: http(s) with something after `//`, or mailto, trimmed; null otherwise. */
export function webHref(raw: string | undefined): string | null {
  if (raw === undefined) return null
  const value = raw.trim()
  if (!/^(?:https?:\/\/[^\s\u0000-\u001f\u007f]+|mailto:[^\s\u0000-\u001f\u007f]+)$/i.test(value)) return null
  return value
}

/**
 * A bare http(s) address that starts at `at`, as [end, href], or null. It runs to whitespace or
 * `<`; trailing `.,:;!?'"*_~` and a `)` without a `(` to match are removed, repeatedly. The caller
 * checks what comes before it.
 */
export function bareUrlAt(text: string, at: number): [number, string] | null {
  const match = /^https?:\/\/[^\s<]+/i.exec(text.slice(at))
  if (!match) return null
  let url = match[0]
  for (;;) {
    const last = url[url.length - 1]
    if (/[.,:;!?'"*_~]/.test(last)) url = url.slice(0, -1)
    else if (last === ')' && (url.match(/\)/g)?.length ?? 0) > (url.match(/\(/g)?.length ?? 0)) url = url.slice(0, -1)
    else break
  }
  const href = webHref(url)
  return href && url.length > url.indexOf('//') + 2 ? [at + url.length, href] : null
}

/** True when a bare address may start at `at`: the start of the text, or after whitespace or `(`. */
export function bareUrlMayStart(text: string, at: number): boolean {
  const ch = text[at]
  return (ch === 'h' || ch === 'H') && (at === 0 || /[\s(]/.test(text[at - 1]))
}
