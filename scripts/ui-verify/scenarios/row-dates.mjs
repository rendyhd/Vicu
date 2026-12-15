// row-dates: where a row's date phrases sit (design system section 4, `rowDates` in
// design-tokens-v1.json; rendyhd/Vicu#98 and rendyhd/Vicu-Mobile#137). Beside the title, unless that
// costs the title a line; then at the start of the meta line.
//
//   A. Compact rows, B. Comfortable rows: every window width from 360 to 1280 px. What each row should
//      do is worked out here from the width the title needs on one line, not with the app's own code.
//   C. Quick View, with the same check.
//
// The phrases follow the computer's 12 or 24 hour clock, so their widths differ per computer; the
// check does not depend on it. It makes the project "RD137 desktop" and deletes it at the end.
// Run it alone: --scenario row-dates.
import { at, createApi, readApiToken } from '../lib.mjs'

export const meta = {
  id: 'row-dates',
  wave: null,
  title: 'Row dates: beside the title unless they cost it a line',
}

const PROJECT = 'RD137 desktop'
const TASKS = [
  { title: 'Call Sam', start_date: at(0, 22, 0, 0), end_date: at(0, 22, 15, 0) },
  { title: 'Mount some acoustic panels', start_date: at(0, 17, 30, 0), end_date: at(0, 17, 45, 0), priority: 3 },
  { title: 'Personally invite people to show', start_date: at(0, 18, 30, 0), end_date: at(0, 18, 45, 0), priority: 5 },
  { title: 'Maybe build a lamp or at least start', start_date: at(0, 22, 30, 0), end_date: at(0, 22, 45, 0) },
  { title: 'Book flights', due_date: at(1) },
  { title: 'Send the signed lease back to the landlord, keep a copy and ask when the deposit comes back', due_date: at(-2) },
]
const WIDTHS = [360, 400, 440, 480, 540, 600, 700, 800, 960, 1280]

/** Each row in `root` with dates: where they are, and where they belong by the title's one-line width. */
function readRows({ rowSelector, titleSelector, datesSelector, gapOf }) {
  return [...document.querySelectorAll(rowSelector)].flatMap((row) => {
    const title = row.querySelector(titleSelector)
    const dates = row.querySelector(datesSelector)
    if (!title || !dates || dates.offsetWidth === 0) return []
    const range = document.createRange()
    range.selectNodeContents(title)
    const before = title.style.cssText
    title.style.cssText += ';white-space:nowrap;display:inline-block;width:auto;max-width:none;overflow:visible;flex:none;-webkit-line-clamp:unset'
    const needs = range.getBoundingClientRect().width
    title.style.cssText = before
    const below = dates.getBoundingClientRect().top > title.getBoundingClientRect().top + 14
    const host = dates.parentElement
    const gap = below ? gapOf.below : (parseFloat(getComputedStyle(host).columnGap) || 0) * (gapOf.always || [...host.children].some((c) => c !== dates && c.offsetWidth > 0) ? 1 : 0)
    const width = title.getBoundingClientRect().width
    const room = dates.offsetWidth + gap
    const alone = below ? width : width + room
    const beside = alone - room
    const should = needs <= beside - 1 ? 'beside' : needs > beside + 1 && needs <= alone - 1 ? 'below' : 'either'
    return [{ title: title.textContent, is: below ? 'below' : 'beside', should, needs: Math.round(needs), beside: Math.round(beside), alone: Math.round(alone) }]
  })
}

const wrong = (rows) => rows.filter((r) => r.should !== 'either' && r.should !== r.is)

export default async function run(h) {
  const page = h.page
  const api = createApi(readApiToken())
  const removeProjects = async () => {
    for (const p of await api.list('/projects')) if (p.title === PROJECT) await api.del(`/projects/${p.id}`)
  }
  await removeProjects()
  const project = await api.post('/projects', { title: PROJECT })
  const ids = []
  for (const task of TASKS) ids.push((await api.post(`/projects/${project.id}/tasks`, task)).id)
  const query = {
    rowSelector: ids.map((id) => `[data-task-id="${id}"]`).join(','),
    titleSelector: '.text-task-title',
    datesSelector: '.inline-flex.shrink-0.items-center.gap-2',
    // Below, the gap beside would be 8 px when the cluster keeps a mark: the check allows for it.
    gapOf: { below: 8, always: false },
  }

  try {
    for (const density of ['compact', 'comfortable']) {
      await page.evaluate((value) => window.api.saveConfigPatch({ row_density: value }), density)
      // The project was made outside the app: drop what it cached.
      await page.evaluate(async () => {
        const dbs = (await indexedDB.databases?.()) ?? []
        await Promise.all(dbs.map((d) => new Promise((done) => {
          const request = indexedDB.deleteDatabase(d.name)
          request.onsuccess = request.onerror = request.onblocked = () => done(undefined)
        })))
      })
      await page.reload()
      await h.wait(1500)
      await h.goto(`/project/${project.id}`)
      await page.locator(`[data-task-id="${ids[0]}"]`).waitFor({ timeout: 10000 })
      const seen = new Set()
      for (const width of WIDTHS) {
        await h.resize(width, 760)
        await h.wait(350)
        const rows = await page.evaluate(readRows, query)
        for (const r of rows) seen.add(r.is)
        await h.assert(`${density}, ${width} px: each row's dates are where they belong`, {
          ok: rows.length === TASKS.length && wrong(rows).length === 0,
          detail: JSON.stringify(rows.length === TASKS.length ? wrong(rows) : rows),
        })
        const again = await page.evaluate(readRows, query)
        await h.assert(`${density}, ${width} px: they stay put`, JSON.stringify(again) === JSON.stringify(rows))
        if ([360, 440, 1280].includes(width)) await h.capture(`${density}-${width}`)
      }
      await h.assert(`${density}: both places were seen`, { ok: seen.size === 2, detail: [...seen].join(', ') })
    }

    const qv = await h.showQuick('view')
    await qv.locator('.task-item').first().waitFor({ timeout: 10000 })
    await h.wait(1200)
    const quick = await qv.evaluate(readRows, {
      rowSelector: '.task-item',
      titleSelector: '.task-title',
      datesSelector: '.task-dates',
      gapOf: { below: 10, always: true },
    })
    await h.capture('quick-view', { page: qv, transparent: true })
    await h.assert('Quick View: each row\'s dates are where they belong', { ok: quick.length > 0 && wrong(quick).length === 0, detail: `${quick.length} rows; ${JSON.stringify(wrong(quick))}` })
    await h.hideQuick('view')
  } finally {
    await page.evaluate(() => window.api.saveConfigPatch({ row_density: 'compact' })).catch(() => {})
    await removeProjects().catch(() => {})
  }
}
