// row-dates: where a row's trailing cluster and its priority dot stand (design system sections 3 and 4,
// `rowDates` and `priority` in design-tokens-v1.json; rendyhd/Vicu#98, rendyhd/Vicu-Mobile#137 and
// #144). Always right aligned: on the title's last line, or on the line under it when it does not fit.
//
//   A. Compact rows, B. Comfortable rows: every window width from 360 to 1280 px.
//   C. Quick View, with the same checks.
//
// On every row: the cluster ends 23 px from the row's edge, with or without a priority or a reminder;
// the dot's middle is 16 px from the edge, on the cluster's line; the cluster is on the title's last line
// exactly when it fits there; and it never covers the title.
//
// It makes the project "RD137 desktop" and deletes it at the end.
// Run it alone: --scenario row-dates.
import { at, createApi, readApiToken } from '../lib.mjs'

export const meta = {
  id: 'row-dates',
  wave: null,
  title: 'Row dates: right aligned on the last line of the title, or under it',
}

const PROJECT = 'RD137 desktop'
const LEASE = 'Send the signed lease back to the landlord, keep a copy and ask when the deposit comes back'
const ESSAY = `${LEASE}, then plan the move with the neighbours, book a van for the weekend, pack the kitchen last and leave the keys with the caretaker on the ground floor before noon`
const NOTE = '<p>Ask for the panels with the wood finish, and whether they can be glued.</p>'
// `short`: the dates say no more than a day, so a Compact title is cut off for them.
const TASKS = [
  { title: 'Call Sam', start_date: at(0, 22, 0, 0), end_date: at(0, 22, 15, 0), short: false },
  { title: 'Mount some acoustic panels', due_date: at(0), priority: 3, description: NOTE, short: true },
  { title: 'Personally invite people to show', start_date: at(0, 18, 30, 0), end_date: at(0, 18, 45, 0), priority: 5, description: NOTE, short: false },
  { title: 'Maybe build a lamp or at least start', due_date: at(0), reminders: [{ reminder: at(0, 9, 0, 0) }], short: true },
  { title: 'Book flights', due_date: at(1, 15, 0, 0), priority: 1, short: false },
  { title: LEASE, due_date: at(-2), priority: 2, short: true },
  { title: ESSAY, due_date: at(1, 15, 0, 0), priority: 4, short: false },
  { title: 'Only a priority', priority: 4, short: true },
]
const TASK = Object.fromEntries(TASKS.map((task) => [task.title, task]))
const WIDTHS = [360, 400, 440, 480, 540, 600, 700, 800, 960, 1280]

/** Each row in `root`: where its title's lines, its cluster and its dot are. */
function readRows({ rowSelector, titleSelector, clusterSelector }) {
  return [...document.querySelectorAll(rowSelector)].flatMap((row) => {
    const title = row.querySelector(titleSelector)
    if (!title) return []
    const edge = row.getBoundingClientRect().right
    const box = title.getBoundingClientRect()
    const range = document.createRange()
    range.selectNodeContents(title)
    const rects = [...range.getClientRects()].filter((r) => r.width > 0)
    const bottoms = [...new Set(rects.map((r) => Math.round((r.top + r.bottom) / 2)))].sort((a, b) => a - b)
    const lines = bottoms.filter((y, i) => i === 0 || y - bottoms[i - 1] > 8)
    const shown = lines.filter((y) => y < box.bottom)
    const lastRight = (y) => Math.max(...rects.filter((r) => Math.abs((r.top + r.bottom) / 2 - y) <= 8).map((r) => r.right))
    const cluster = row.querySelector(clusterSelector)
    const c = cluster && cluster.offsetWidth > 0 ? cluster.getBoundingClientRect() : null
    const circle = row.querySelector('[data-priority-mark] circle')?.getBoundingClientRect()
    const lastLine = shown[shown.length - 1]
    return [{
      title: title.textContent,
      lines: lines.length,
      cut: lines.length > shown.length || title.scrollWidth > title.clientWidth,
      // Room on the title's last line for the cluster, when the title is not cut off there.
      room: c ? Math.round(edge - 23 - lastRight(lines[lines.length - 1]) - 6 - c.width) : null,
      onTitle: c ? Math.abs((c.top + c.bottom) / 2 - lastLine) <= 3 : null,
      under: c ? c.top >= box.bottom - 1 : null,
      end: c ? Math.round(edge - c.right) : null,
      gap: c ? Math.round(c.left - Math.min(box.right, lastRight(lastLine))) : null,
      dot: circle ? Math.round(edge - (circle.left + circle.right) / 2) : null,
      dotOff: circle ? Math.round((circle.top + circle.bottom) / 2 - (c ? (c.top + c.bottom) / 2 : lastLine)) : null,
    }]
  })
}

/** What is wrong with the rows of this scenario; `maxLines` is the title's limit. */
function wrong(rows, maxLines) {
  return rows.filter((r) => r.title in TASK).flatMap((r) => {
    const task = TASK[r.title]
    const said = []
    if (task.priority ? r.dot !== 16 || Math.abs(r.dotOff) > 2 : r.dot !== null) said.push('dot')
    if (r.end !== null) {
      if (r.end !== 23) said.push('end')
      const fits = r.lines <= maxLines && r.room >= 0
      const title = fits || (maxLines === 1 && task.short)
      // One pixel either way is rounding.
      if (Math.abs(r.room) > 1 && (title ? !r.onTitle : !r.under)) said.push(title ? 'not on the title line' : 'not under the title')
      if (r.onTitle && r.gap < 5) said.push('over the title')
    }
    return said.length ? [{ said, ...r, title: r.title.slice(0, 24) }] : []
  })
}

export default async function run(h) {
  const page = h.page
  const api = createApi(readApiToken())
  const removeProjects = async () => {
    for (const p of await api.list('/projects')) if (p.title === PROJECT) await api.del(`/projects/${p.id}`)
  }
  await removeProjects()
  const project = await api.post('/projects', { title: PROJECT })
  const ids = []
  for (const { short: _short, ...task } of TASKS) ids.push((await api.post(`/projects/${project.id}/tasks`, task)).id)
  const query = {
    rowSelector: ids.map((id) => `[data-task-id="${id}"]`).join(','),
    titleSelector: '.text-task-title',
    clusterSelector: '[data-row-cluster]',
  }

  try {
    for (const [density, maxLines] of [['compact', 1], ['comfortable', 3]]) {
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
        for (const r of rows) if (r.end !== null) seen.add(r.onTitle)
        await h.assert(`${density}, ${width} px: each row's cluster and dot are where they belong`, {
          ok: rows.length === TASKS.length && wrong(rows, maxLines).length === 0,
          detail: JSON.stringify(rows.length === TASKS.length ? wrong(rows, maxLines) : rows),
        })
        const again = await page.evaluate(readRows, query)
        await h.assert(`${density}, ${width} px: they stay put`, JSON.stringify(again) === JSON.stringify(rows))
        if ([360, 440, 700, 1280].includes(width)) await h.capture(`${density}-${width}`)
      }
      await h.assert(`${density}: both places were seen`, { ok: seen.size === 2, detail: [...seen].join(', ') })
    }

    // Quick View keeps its list and the projects it knows for 30 s: show it again when it has not seen the new one.
    let qv = await h.showQuick('view')
    const listed = () => qv.locator('.task-item', { hasText: 'Maybe build a lamp or at least start' }).first().waitFor({ timeout: 5000 }).then(() => true, () => false)
    for (let i = 0; i < 2 && !(await listed()); i++) {
      await h.hideQuick('view')
      await h.wait(32000)
      qv = await h.showQuick('view')
    }
    await h.wait(800)
    const quick = await qv.evaluate(readRows, {
      rowSelector: '.task-item',
      titleSelector: '.task-title',
      clusterSelector: '.task-cluster',
    })
    await h.capture('quick-view', { page: qv, transparent: true })
    await h.assert("Quick View: each row's cluster and dot are where they belong", { ok: quick.some((r) => r.title in TASK) && wrong(quick, Infinity).length === 0, detail: `${quick.length} rows; ${JSON.stringify(wrong(quick, Infinity))}` })
    await h.hideQuick('view')
  } finally {
    await page.evaluate(() => window.api.saveConfigPatch({ row_density: 'compact' })).catch(() => {})
    await removeProjects().catch(() => {})
  }
}
