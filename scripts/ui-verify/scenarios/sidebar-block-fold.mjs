// sidebar-block-fold: the Projects, Lists and Labels blocks fold to their header and stay that way
// (issue rendyhd/Vicu-Mobile#129).
//
//   A. All three are open, each header a button that says so.
//   B. A click on Labels folds it: its rows leave the sidebar, sidebar_collapsed_blocks is saved,
//      the other two stay open.
//   C. It stays folded after a reload.
//   D. Folded, the + of Labels still opens the label dialog.
//   E. Folded, the + of Projects opens the block and shows the new project's row.
//   F. The keyboard does the same (Enter on the Lists header), and the focus stays on the header.
// Opens every block again at the end.
export const meta = {
  id: 'block-fold',
  wave: null,
  title: 'Sidebar: Projects, Lists and Labels fold to their header and stay that way',
}

export default async function run(h) {
  const page = h.page
  const aside = () => page.locator('aside').first()
  const header = (name) => aside().getByRole('button', { name, exact: true })
  const projectRows = () => page.locator('aside [data-sidebar-project]')
  const saved = () => page.evaluate(async () => (await window.api.getConfig())?.sidebar_collapsed_blocks ?? null)
  /** Open: the header names what it shows and that is there. Folded: it names nothing. */
  const state = async (name) => {
    const expanded = await header(name).getAttribute('aria-expanded').catch(() => null)
    const controls = await header(name).getAttribute('aria-controls').catch(() => null)
    const shown = controls ? await page.locator(`[id="${controls}"]`).count() : 0
    return { expanded, shown }
  }
  const isOpen = async (name) => { const s = await state(name); return s.expanded === 'true' && s.shown === 1 }
  const isFolded = async (name) => { const s = await state(name); return s.expanded === 'false' && s.shown === 0 }
  const reload = async () => {
    await page.reload()
    await h.wait(1200)
    await h.goto('/today')
    await h.wait(600)
  }

  await h.resize(1280, 820)
  try {
    await page.evaluate(() => window.api.saveConfigPatch({ sidebar_collapsed_blocks: [] }))
    await reload()

    // ---- A. Open ------------------------------------------------------------------------------
    await header('Projects').waitFor({ timeout: 5000 }).catch(() => {})
    for (const name of ['Projects', 'Lists', 'Labels']) {
      await h.assert(`A: ${name} has a header that says it is open, with its rows under it`, async () => {
        const s = await state(name)
        return { ok: s.expanded === 'true' && s.shown === 1, detail: JSON.stringify(s) }
      })
    }
    const projectsOpen = await projectRows().count()
    await h.assert('A: the projects are listed', { ok: projectsOpen > 0, detail: `${projectsOpen} rows` })
    await h.capture('blocks-open', { clip: aside() })

    // ---- B. Fold Labels -----------------------------------------------------------------------
    await header('Labels').click()
    await h.wait(400)
    await h.assert('B: a click folds Labels: its rows leave the sidebar', async () => {
      const s = await state('Labels')
      return { ok: s.expanded === 'false' && s.shown === 0, detail: JSON.stringify(s) }
    })
    await h.assert('B: Projects and Lists stay open', async () => ({
      ok: (await isOpen('Projects')) && (await isOpen('Lists')) && (await projectRows().count()) === projectsOpen,
    }))
    await h.assert('B: the choice is saved as sidebar_collapsed_blocks', async () => {
      const value = await saved()
      return { ok: JSON.stringify(value) === '["labels"]', detail: JSON.stringify(value) }
    })
    await h.capture('labels-folded', { clip: aside() })
    const axe = await h.axe('aside [data-sidebar-block]', { label: 'Sidebar blocks, Labels folded' })
    await h.assert('B: axe finds no serious or critical violation in the blocks', {
      ok: axe.filter((v) => v.impact === 'serious' || v.impact === 'critical').length === 0,
      detail: axe.map((v) => v.id).join(', '),
    })

    // ---- C. Stays folded ------------------------------------------------------------------------
    await reload()
    await header('Labels').waitFor({ timeout: 5000 }).catch(() => {})
    await h.assert('C: Labels is still folded after a reload, the others still open', async () => ({
      ok: (await isFolded('Labels')) && (await isOpen('Projects')) && (await isOpen('Lists')),
    }))

    // ---- D. + of a folded Labels ----------------------------------------------------------------
    await aside().getByRole('button', { name: 'New label', exact: true }).click()
    await h.wait(500)
    await h.assert('D: folded, the + of Labels still opens the label dialog', async () => {
      const dialogs = await page.getByRole('dialog').count()
      return { ok: dialogs === 1, detail: `${dialogs} dialogs` }
    })
    await h.key('Escape')
    await h.wait(300)

    // ---- E. + of a folded Projects --------------------------------------------------------------
    await header('Projects').click()
    await h.wait(400)
    await h.assert('E: Projects folds: no project is left in the sidebar', async () => {
      const rows = await projectRows().count()
      return { ok: (await isFolded('Projects')) && rows === 0, detail: `${rows} rows` }
    })
    await h.capture('projects-and-labels-folded', { clip: aside() })
    await aside().getByRole('button', { name: 'New project', exact: true }).click()
    await h.wait(500)
    await h.assert('E: its + opens the block and shows the new project\'s row with the focus in it', async () => {
      const rows = await projectRows().count()
      const typing = await page.evaluate(() => document.activeElement?.tagName === 'INPUT' && document.activeElement.closest('aside') != null)
      return { ok: (await isOpen('Projects')) && rows === projectsOpen && typing, detail: `${rows} rows, typing ${typing}` }
    })
    await h.key('Escape')
    await h.wait(300)
    await h.assert('E: opening it took Projects out of what is saved', async () => {
      const value = await saved()
      return { ok: JSON.stringify(value) === '["labels"]', detail: JSON.stringify(value) }
    })

    // ---- F. Keyboard ------------------------------------------------------------------------------
    await header('Lists').focus()
    await h.key('Enter')
    await h.wait(400)
    await h.assert('F: Enter on the Lists header folds it and keeps the focus there', async () => {
      const focused = await page.evaluate(() => document.activeElement?.getAttribute('aria-expanded'))
      return { ok: (await isFolded('Lists')) && focused === 'false', detail: `focus ${focused}` }
    })
    await h.key('Enter')
    await h.wait(400)
    await h.assert('F: Enter again opens it', async () => ({ ok: await isOpen('Lists') }))
  } finally {
    await page.evaluate(() => window.api.saveConfigPatch({ sidebar_collapsed_blocks: [] })).catch(() => {})
  }
}
