// blocked-tasks (rendyhd/Vicu#84 and rendyhd/Vicu-Mobile#126, docs/cross-app-semantics-v1.md
// sections 3.2, 3.6 and 3.10, design system section 4): blocked tasks and relations.
//
//   A. Rows: a task with open blockers has the Blocked mark with their number (a done blocker does
//      not count), and its tooltip names them; the others have none.
//   B. The card: the Relations chip with the count, the relations by kind under the notes, a done
//      blocker shown as done.
//   C. A kind's + opens Add relation on that kind: the open tasks of the project, a task already
//      blocking and one that would close a loop listed but refused; picking one writes it to the
//      server, and the mark counts it.
//   D. Its X removes it again, on the server too.
//   E. A custom list on the project: "Project order" in Sort by, Blocked tasks Only and Hide, and
//      Blockers first moving the blockers above the task they block.
//
// It makes the project "BLKD desktop" and a custom list, and deletes them at the end. It syncs a
// custom list, so it is destructive. Run it alone: --scenario blocked-tasks.
import { at } from '../lib.mjs'

export const meta = {
  id: 'BLK',
  wave: null,
  destructive: true,
  title: 'Blocked tasks: row mark, relations in the card, Add relation, custom list (Vicu#84)',
}

const PROJECT = 'BLKD desktop'
const LIST = 'BLKD blocked'
const BUILD = 'BLKD Build workbench'
const PAINT = 'BLKD Paint shed'
const SWEEP = 'BLKD Sweep floor'
const WOOD = 'BLKD Order wood'
const SCREWS = 'BLKD Buy screws'
const SAND = 'BLKD Sand boards'
const MEASURE = 'BLKD Measure garage'

export default async function run(h) {
  const page = h.page
  await h.resize(1280, 820)
  await h.dismiss()
  const removeProjects = async () => {
    const answer = await h.api('GET', '/projects?per_page=200')
    for (const p of Array.isArray(answer) ? answer : answer?.items ?? []) if (p.title === PROJECT) await h.api('DELETE', `/projects/${p.id}`)
  }
  await removeProjects()
  const project = await h.api('POST', '/projects', { title: PROJECT })
  const id = {}
  for (const [title, days] of [[BUILD, 0], [PAINT, 1], [SWEEP, 2], [WOOD, 3], [SCREWS, 4], [SAND, 5]]) {
    id[title] = (await h.api('POST', `/projects/${project.id}/tasks`, { title, due_date: at(days) })).id
  }
  id[MEASURE] = (await h.api('POST', `/projects/${project.id}/tasks`, { title: MEASURE, done: true })).id
  const relate = (from, kind, to) => h.api('POST', `/tasks/${id[from]}/relations`, { other_task_id: id[to], relation_kind: kind })
  await relate(BUILD, 'blocked', WOOD)
  await relate(BUILD, 'blocked', SCREWS)
  await relate(BUILD, 'blocked', MEASURE)
  await relate(PAINT, 'blocked', BUILD)
  await relate(BUILD, 'related', SWEEP)

  const row = (title) => page.locator(`main [data-task-id="${id[title]}"]`).first()
  const mark = (title) => row(title).locator('[data-blocked-mark]')
  const blockersOnServer = async (title) => ((await h.api('GET', `/tasks/${id[title]}`)).related_tasks?.blocked ?? []).map((t) => t.title).sort()
  const until = async (fn, timeout = 15000) => {
    const end = Date.now() + timeout
    let last
    while (Date.now() < end) {
      last = await fn().catch(() => undefined)
      if (last) return last
      await h.wait(250)
    }
    return last
  }
  const nav = page.locator('nav[aria-label="Custom lists"]')
  const listButton = nav.getByRole('button', { name: LIST })
  const dialog = page.locator('dialog[open]')

  try {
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
    await row(BUILD).waitFor({ timeout: 10000 })
    await h.wait(600)

    // ---- A. Rows ----------------------------------------------------------------------------
    await h.assert('A: the task with two open blockers says "Blocked by 2 open tasks" (the done one is not counted)', {
      ok: (await mark(BUILD).getAttribute('aria-label').catch(() => null)) === 'Blocked by 2 open tasks',
      detail: await mark(BUILD).getAttribute('aria-label').catch(() => 'no mark'),
    })
    await h.assert('A: the task waiting on it says "Blocked by 1 open task"', (await mark(PAINT).getAttribute('aria-label').catch(() => null)) === 'Blocked by 1 open task')
    for (const title of [SWEEP, WOOD, SCREWS, SAND]) await h.assert(`A: "${title}" has no mark`, (await mark(title).count()) === 0)
    await mark(BUILD).hover()
    await h.wait(700)
    const tip = (await page.locator('.vicu-tooltip').allTextContents()).join(' | ')
    await h.assert('A: the mark\'s tooltip names the open blockers', { ok: tip.includes(WOOD) && tip.includes(SCREWS) && !tip.includes(MEASURE), detail: tip })
    await h.capture('A-rows')

    // ---- B. The card ------------------------------------------------------------------------
    await page.mouse.move(5, 400)
    await row(BUILD).click({ position: { x: 180, y: 12 } })
    const relations = row(BUILD).locator('[data-task-relations]')
    await relations.waitFor({ timeout: 5000 })
    await h.wait(500)
    const chip = row(BUILD).locator('button[data-prop="relations"]')
    await h.assert('B: the Relations chip counts the relations', { ok: (await chip.getAttribute('aria-label')) === 'Relations: 5', detail: await chip.getAttribute('aria-label') })
    for (const kind of ['Blocked by', 'Blocking', 'Related']) {
      await h.assert(`B: the card has the "${kind}" group`, (await relations.getByRole('region', { name: kind, exact: true }).count()) === 1)
    }
    const blockedBy = relations.getByRole('region', { name: 'Blocked by', exact: true })
    await h.assert('B: the open blockers are under Blocked by', (await blockedBy.getByRole('button', { name: `Open ${WOOD}, open` }).count()) === 1 && (await blockedBy.getByRole('button', { name: `Open ${SCREWS}, open` }).count()) === 1)
    await h.assert('B: the done blocker is listed as done', (await blockedBy.getByRole('button', { name: `Open ${MEASURE}, done` }).count()) === 1)
    await h.assert('B: the task waiting on it is under Blocking', (await relations.getByRole('region', { name: 'Blocking', exact: true }).getByRole('button', { name: `Open ${PAINT}, open` }).count()) === 1)
    await h.capture('B-card')
    const cardAxe = await h.axe('[data-task-relations]', { label: 'relations' })
    await h.assert('B: the relations have no serious accessibility problems', { ok: !cardAxe.some((v) => v.impact === 'serious' || v.impact === 'critical'), detail: cardAxe.map((v) => v.id).join(',') })

    // ---- C. Add relation --------------------------------------------------------------------
    await relations.locator('[data-relation-add="blocked"]').click()
    const popover = page.getByRole('dialog', { name: 'Add relation' })
    await popover.waitFor({ timeout: 4000 })
    await h.wait(300)
    await h.assert('C: Blocked by is the kind picked', (await popover.locator('[data-relation-kind="blocked"]').getAttribute('aria-pressed')) === 'true')
    await h.assert('C: it says which way Blocked by goes', (await popover.getByText(`${BUILD} waits until the task you pick is done.`).count()) === 1)
    await h.assert('C: before anything is typed it lists the open tasks of the project', (await popover.getByText(`Open tasks in ${PROJECT}`).count()) === 1)
    const option = (title) => popover.locator(`[data-relation-candidate="${id[title]}"]`)
    await h.assert('C: the project\'s other open tasks are offered', (await option(SAND).count()) === 1 && (await option(SWEEP).count()) === 1)
    await h.assert('C: a done task is not offered before a search', (await option(MEASURE).count()) === 0)
    await h.assert('C: a task already blocking it is refused and says so', (await option(WOOD).getAttribute('aria-disabled')) === 'true' && (await option(WOOD).textContent()).includes(`Already blocks ${BUILD}`))
    await h.assert('C: a task that waits on it is refused as a loop', (await option(PAINT).getAttribute('aria-disabled')) === 'true' && (await option(PAINT).textContent()).includes('Waits on this task, so it cannot block it'))
    await h.capture('C-add-relation')
    const addAxe = await h.axe('[role="dialog"]', { label: 'add relation' })
    await h.assert('C: Add relation has no serious accessibility problems', { ok: !addAxe.some((v) => v.impact === 'serious' || v.impact === 'critical'), detail: addAxe.map((v) => v.id).join(',') })
    await option(SAND).click()
    await h.assert('C: picking a task writes Blocked by to the server', { ok: !!(await until(async () => (await blockersOnServer(BUILD)).includes(SAND))), detail: (await blockersOnServer(BUILD)).join(', ') })
    await h.assert('C: the card lists it under Blocked by', (await until(async () => (await blockedBy.getByRole('button', { name: `Open ${SAND}, open` }).count()) === 1)) === true)
    // The open card has no meta line: close it to read the row's mark.
    await page.keyboard.press('Escape')
    await h.wait(300)
    await page.keyboard.press('Escape')
    await h.assert('C: the closed row counts it', { ok: !!(await until(async () => (await mark(BUILD).getAttribute('aria-label')) === 'Blocked by 3 open tasks')), detail: await mark(BUILD).getAttribute('aria-label').catch(() => 'no mark') })
    await row(BUILD).click({ position: { x: 180, y: 12 } })
    await relations.waitFor({ timeout: 5000 })
    await h.wait(400)

    // ---- D. Remove --------------------------------------------------------------------------
    const sandRow = blockedBy.locator(`[data-relation-row="blocked:${id[SAND]}"]`)
    await sandRow.hover()
    await h.wait(300)
    await h.capture('D-hover-remove')
    await sandRow.getByRole('button', { name: `Remove the relation to ${SAND}` }).click()
    await h.assert('D: the removed relation leaves the card', (await until(async () => (await sandRow.count()) === 0)) === true)
    await h.assert('D: and the server', { ok: !!(await until(async () => !(await blockersOnServer(BUILD)).includes(SAND))), detail: (await blockersOnServer(BUILD)).join(', ') })

    // The chip opens Add relation too, on Blocked by.
    await chip.click()
    await popover.waitFor({ timeout: 4000 })
    await h.assert('D: the Relations chip opens Add relation', (await popover.count()) === 1)
    await popover.locator('[data-relation-kind="related"]').click()
    await h.assert('D: another kind says its own sentence', (await popover.getByText(`${BUILD} and the task you pick are related.`).count()) === 1)
    await page.keyboard.press('Escape')
    await h.wait(300)
    await page.keyboard.press('Escape')
    await h.wait(400)

    // ---- E. A custom list -------------------------------------------------------------------
    await page.getByRole('button', { name: 'New list' }).click()
    await dialog.waitFor()
    await dialog.getByLabel('Name', { exact: true }).fill(LIST)
    await dialog.locator('label', { hasText: PROJECT }).locator('input[type="checkbox"]').check()
    const sort = dialog.getByLabel('Sort by', { exact: true })
    const sortOptions = await sort.locator('option').allTextContents()
    await h.assert('E: the sort is called "Project order"', { ok: sortOptions.includes('Project order') && !sortOptions.includes('Position'), detail: sortOptions.join(', ') })
    await sort.selectOption('position')
    await h.assert('E: with a note on what it does', (await dialog.getByText("Projects by name, then each project's own order").count()) >= 1)
    await sort.selectOption('due_date')
    await dialog.locator('[data-blocked-option="only"]').click()
    await dialog.locator('[data-blocked-condition]').scrollIntoViewIfNeeded()
    await h.capture('E-editor')
    const editorAxe = await h.axe('dialog[open]', { label: 'list editor' })
    await h.assert('E: the list editor has no serious accessibility problems', { ok: !editorAxe.some((v) => v.impact === 'serious' || v.impact === 'critical'), detail: editorAxe.map((v) => v.id).join(',') })
    await dialog.getByRole('button', { name: 'Create' }).click()
    await listButton.waitFor({ timeout: 8000 })
    await listButton.click()

    const shown = async () => (await page.locator('main [data-task-id]').evaluateAll((els) => els.map((el) => Number(el.getAttribute('data-task-id')))))
      .filter((n, i, all) => all.indexOf(n) === i && n > 0)
    const titlesOf = (ids) => ids.map((n) => Object.keys(id).find((t) => id[t] === n) ?? String(n))
    const expect = async (label, titles) => {
      const want = JSON.stringify(titles.map((t) => id[t]))
      const got = await until(async () => { const now = await shown(); return JSON.stringify(now) === want ? now : undefined }) ?? await shown()
      await h.assert(label, { ok: JSON.stringify(got) === want, detail: titlesOf(got).join(' | ') })
    }
    await expect('E: Only shows the blocked tasks', [BUILD, PAINT])
    await h.capture('E-only')

    const edit = async () => {
      await listButton.click({ button: 'right' })
      await page.getByRole('menuitem', { name: 'Edit' }).click()
      await dialog.waitFor()
    }
    await edit()
    await dialog.locator('[data-blocked-option="hide"]').click()
    await dialog.getByRole('button', { name: 'Save' }).click()
    await expect('E: Hide leaves the blocked tasks out', [SWEEP, WOOD, SCREWS, SAND])

    await edit()
    await dialog.locator('[data-blocked-option="show"]').click()
    await dialog.locator('[data-blockers-first] input[type="checkbox"]').check()
    await dialog.getByRole('button', { name: 'Save' }).click()
    await expect('E: Blockers first puts the blockers above the task they block', [WOOD, SCREWS, BUILD, PAINT, SWEEP, SAND])
    await h.capture('E-blockers-first')
  } finally {
    await h.dismiss().catch(() => {})
    if ((await listButton.count().catch(() => 0)) > 0) {
      await listButton.click({ button: 'right' }).catch(() => {})
      await page.getByRole('menuitem', { name: 'Delete' }).click().catch(() => {})
      await h.wait(800)
    }
    await removeProjects().catch(() => {})
  }
}
