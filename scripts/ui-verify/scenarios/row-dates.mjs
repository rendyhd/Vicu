// row-dates: where a row's date phrases sit (design system section 4, `rowDates` in
// design-tokens-v1.json; rendyhd/Vicu#98 and rendyhd/Vicu-Mobile#137). A day stays beside the title; a
// day with a time and a time block go to the start of the meta line, whatever the title and the width.
//
//   A. Compact rows, B. Comfortable rows: every window width from 360 to 1280 px, and the text of a
//      date below starts where the title starts.
//   C. Quick View, with the same check.
//
// It makes the project "RD137 desktop" and deletes it at the end.
// Run it alone: --scenario row-dates.
import { at, createApi, readApiToken } from '../lib.mjs'

export const meta = {
  id: 'row-dates',
  wave: null,
  title: 'Row dates: a day beside the title, a time with a day or a block below it',
}

const PROJECT = 'RD137 desktop'
const TASKS = [
  { title: 'Call Sam', start_date: at(0, 22, 0, 0), end_date: at(0, 22, 15, 0), below: true },
  { title: 'Mount some acoustic panels', due_date: at(0), priority: 3, below: false },
  { title: 'Personally invite people to show', start_date: at(0, 18, 30, 0), end_date: at(0, 18, 45, 0), priority: 5, below: true },
  { title: 'Maybe build a lamp or at least start', due_date: at(0), below: false },
  { title: 'Book flights', due_date: at(1, 15, 0, 0), below: true },
  { title: 'Send the signed lease back to the landlord, keep a copy and ask when the deposit comes back', due_date: at(-2), below: false },
]
const BELOW = Object.fromEntries(TASKS.map((task) => [task.title, task.below]))
const WIDTHS = [360, 400, 440, 480, 540, 600, 700, 800, 960, 1280]

/** Each row in `root` with dates: whether they are below the title, and how far their text starts from the title's. */
function readRows({ rowSelector, titleSelector, datesSelector }) {
  return [...document.querySelectorAll(rowSelector)].flatMap((row) => {
    const title = row.querySelector(titleSelector)
    const dates = row.querySelector(datesSelector)
    if (!title || !dates || dates.offsetWidth === 0) return []
    const range = document.createRange()
    range.selectNodeContents(dates)
    const walker = document.createTreeWalker(dates, NodeFilter.SHOW_TEXT)
    const text = walker.nextNode()
    if (text) range.selectNodeContents(text)
    const below = dates.getBoundingClientRect().top > title.getBoundingClientRect().top + 14
    return [{ title: title.textContent, below, indent: Math.round(range.getBoundingClientRect().left - title.getBoundingClientRect().left) }]
  })
}

/** The rows of this scenario that are not where they belong. */
const wrong = (rows) => rows.filter((r) => r.title in BELOW && (r.below !== BELOW[r.title] || (r.below && r.indent !== 0)))

export default async function run(h) {
  const page = h.page
  const api = createApi(readApiToken())
  const removeProjects = async () => {
    for (const p of await api.list('/projects')) if (p.title === PROJECT) await api.del(`/projects/${p.id}`)
  }
  await removeProjects()
  const project = await api.post('/projects', { title: PROJECT })
  const ids = []
  for (const { below: _below, ...task } of TASKS) ids.push((await api.post(`/projects/${project.id}/tasks`, task)).id)
  const query = {
    rowSelector: ids.map((id) => `[data-task-id="${id}"]`).join(','),
    titleSelector: '.text-task-title',
    datesSelector: '[data-row-dates]',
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
        for (const r of rows) seen.add(r.below)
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
    })
    await h.capture('quick-view', { page: qv, transparent: true })
    await h.assert('Quick View: each row\'s dates are where they belong', { ok: quick.some((r) => r.title in BELOW) && wrong(quick).length === 0, detail: `${quick.length} rows; ${JSON.stringify(wrong(quick))}` })
    await h.hideQuick('view')
  } finally {
    await page.evaluate(() => window.api.saveConfigPatch({ row_density: 'compact' })).catch(() => {})
    await removeProjects().catch(() => {})
  }
}
