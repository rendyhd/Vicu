// comment-links: links in comments (docs/cross-app-semantics-v1.md section 9.5, "Links" and
// "Bare addresses"; rendyhd/Vicu#79).
//
//   A. A comment as Vikunja's web editor writes it (`<a target rel href>`) shows its text as a link
//      with that address, and the address as its tooltip.
//   B. A bare address typed in a comment is a link too, and the comment can still be edited.
//   C. A link that is not a web or mail address (javascript:) is plain text.
//   D. A click hands the address to the system (shell.openExternal, stubbed) and the window stays
//      on the app.
//
// It works on one throwaway task in the Inbox, deleted at the end. Run it alone:
// --scenario comment-links.

export const meta = {
  id: 'CL',
  wave: null,
  title: 'Links in comments: Vikunja links and bare addresses are links that open in the browser',
}

const COMPOSER = 'textarea[aria-label="Write a comment"]'

export default async function run(h) {
  const page = h.page
  await h.resize(1280, 860)
  await h.dismiss()

  const inbox = h.ids.inbox
  const task = await h.api('POST', `/projects/${inbox}/tasks`, { title: 'CL links in comments' })
  const pane = page.locator('#comments-pane')
  const composer = pane.locator(COMPOSER)
  const thread = pane.locator('ol[aria-label="Comments"]')

  await h.app.evaluate(({ shell }) => {
    globalThis.__clOpened = []
    globalThis.__clOriginalOpen = globalThis.__clOriginalOpen ?? shell.openExternal
    shell.openExternal = async (url) => {
      globalThis.__clOpened.push(url)
    }
  })

  try {
    await h.api('POST', `/tasks/${task.id}/comments`, {
      comment: '<p>See <a target="_blank" rel="noopener noreferrer nofollow" href="https://example.com/docs?a=1&amp;b=2">the docs</a> first.</p>',
    })
    await h.api('POST', `/tasks/${task.id}/comments`, { comment: '<p><a href="javascript:alert(1)">not a link</a></p>' })

    await h.goto(`/project/${inbox}`)
    await h.dismiss()
    const row = page.locator(`[data-task-id="${task.id}"]`)
    await row.scrollIntoViewIfNeeded()
    await row.click({ position: { x: 180, y: 12 } })
    await h.wait(600)
    if (!(await composer.isVisible().catch(() => false))) {
      await page.locator(`[data-task-id="${task.id}"] button[data-prop="comments"]`).click()
    }
    await composer.waitFor({ timeout: 10000 })
    await thread.waitFor({ timeout: 10000 })

    const docs = thread.locator('a', { hasText: 'the docs' })
    await h.assert('A: the web editor link is a link with its address', {
      ok: (await docs.count()) === 1 && (await docs.getAttribute('href')) === 'https://example.com/docs?a=1&b=2',
      detail: String(await docs.getAttribute('href').catch(() => null)),
    })
    await h.assert('A: its tooltip is the address', { ok: (await docs.getAttribute('title')) === 'https://example.com/docs?a=1&b=2' })
    const style = await docs.evaluate((el) => {
      const s = getComputedStyle(el)
      return { line: s.textDecorationLine, color: s.color }
    })
    await h.assert('A: it is underlined', { ok: style.line.includes('underline'), detail: JSON.stringify(style) })
    await h.assert('C: a javascript: link is plain text', {
      ok: (await thread.locator('a', { hasText: 'not a link' }).count()) === 0 && (await thread.getByText('not a link').count()) === 1,
    })

    await composer.fill('Tracking at https://example.org/issue/79. Thanks')
    await pane.locator('button', { hasText: /^Comment$/ }).click()
    const bare = thread.locator('a', { hasText: 'https://example.org/issue/79' })
    await bare.waitFor({ timeout: 10000 })
    await h.assert('B: a bare address is a link without the full stop', {
      ok: (await bare.getAttribute('href')) === 'https://example.org/issue/79' && (await bare.getAttribute('title')) === null,
    })
    const sent = await h.api('GET', `/tasks/${task.id}/comments`)
    const list = Array.isArray(sent) ? sent : (sent?.items ?? [])
    await h.assert('B: it is sent as text, as before', {
      ok: list.some((c) => c.comment === '<p>Tracking at https://example.org/issue/79. Thanks</p>'),
      detail: list.map((c) => c.comment).join(' | '),
    })
    // The Edit button is always there once the comment is sent; hover only shows it.
    let canEdit = false
    for (let i = 0; i < 40 && !canEdit; i++) {
      canEdit = await thread
        .locator('a', { hasText: 'https://example.org/issue/79' })
        .evaluate((el) => !!el.closest('li[aria-label]')?.querySelector('button[aria-label="Edit comment"]'))
        .catch(() => false)
      if (!canEdit) await h.wait(250)
    }
    await h.assert('B: the comment with a bare address can still be edited', { ok: canEdit })
    await h.capture('thread')

    const before = page.url()
    await docs.click()
    await h.wait(500)
    const opened = await h.app.evaluate(() => globalThis.__clOpened)
    await h.assert('D: a click hands the address to the system', {
      ok: opened.length === 1 && opened[0] === 'https://example.com/docs?a=1&b=2',
      detail: JSON.stringify(opened),
    })
    await h.assert('D: the window stays on the app', { ok: page.url() === before, detail: page.url() })
    await h.axe('#comments-pane', { label: 'comments pane with links' })
  } finally {
    await h.app.evaluate(({ shell }) => {
      if (globalThis.__clOriginalOpen) shell.openExternal = globalThis.__clOriginalOpen
      delete globalThis.__clOriginalOpen
      delete globalThis.__clOpened
    })
    await h.api('DELETE', `/tasks/${task.id}`).catch(() => {})
  }
}
