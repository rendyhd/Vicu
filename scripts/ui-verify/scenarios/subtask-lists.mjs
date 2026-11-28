// subtask-lists (Vicu-Mobile#119, cross-app semantics 19): a task's subtasks as a shared list.
// Uses its own throwaway parent with four subtasks in the shared "Trip to Lisbon" project and
// deletes them at the end (the Keep done at the end choice is turned off again first).
//
//   A. The order follows the positions set through the API on the project's table view.
//   B. Dragging the last subtask to the top writes one position, on the table view.
//   C. Sort A to Z renumbers the list by title.
//   D. Keep done at the end puts a done subtask under a "Done" heading.
//   E. The add field finds a done subtask, and Untick reopens it on the server. A subtask added there
//      goes to the end of the list (Vikunja puts a new task first; contract 19.1, "New subtasks").
//   F. The row menu: Move to top writes the subtask before the others; Duplicate puts a copy right
//      after its original.
//   G. A subtask Maya makes through the API appears within about 20 s while the card stays open,
//      with "Added by Maya" after its title. Made outside the app, it comes first (expected).
import { ensureExtraUser, createApi } from '../lib.mjs'

export const meta = {
  id: 'SUBL',
  wave: 3,
  title: 'Subtask lists: order from positions, drag, sort, done at the end, find, row menu, reading again (#119)',
}

const items = (res) => (Array.isArray(res) ? res : (res?.items ?? []))

export default async function run(h) {
  const page = h.page
  const project = h.ids.lisbon
  if (!project || !h.ids.people?.maya) {
    h.emit({ t: 'skip', id: meta.id, message: 'the seed has no shared project: run node scripts/ui-verify/seed.mjs' })
    return
  }
  await h.resize(1280, 820)
  await h.dismiss()

  const made = []
  const make = async (title, api = null) => {
    const task = api ? await api.call('POST', `/projects/${project}/tasks`, { title }) : await h.api('POST', `/projects/${project}/tasks`, { title })
    made.push(task)
    return task
  }
  const relate = async (parentId, childId, api = null) => {
    const call = api ? api.call : h.api
    const body = { other_task_id: childId, relation_kind: 'subtask' }
    await call('PUT', `/tasks/${parentId}/relations`, body).catch(() => call('POST', `/tasks/${parentId}/relations`, body))
  }
  const until = async (read, ok, tries = 40, every = 250) => {
    let value = await read()
    for (let i = 0; i < tries && !ok(value); i++) {
      await h.wait(every)
      value = await read()
    }
    return value
  }

  const views = items(await h.api('GET', `/projects/${project}/views`))
  const kindOf = (v) => (v.view_kind === 2 || v.view_kind === 'table' ? 'table' : v.view_kind === 0 || v.view_kind === 'list' ? 'list' : String(v.view_kind))
  const ranked = [...views].sort((a, b) => (a.position ?? 0) - (b.position ?? 0) || a.id - b.id)
  const table = ranked.find((v) => kindOf(v) === 'table')
  if (!table) {
    h.emit({ t: 'skip', id: meta.id, message: 'the shared project has no table view' })
    return
  }
  const setPosition = (id, position) => h.api('PUT', `/tasks/${id}/position`, { project_view_id: table.id, position })
  const positionsOf = async (ids) => {
    const listed = items(await h.api('GET', `/projects/${project}/views/${table.id}/tasks?filter=${encodeURIComponent(`id in ${ids.join(', ')}`)}&per_page=50`))
    return new Map(listed.map((t) => [t.id, t.position]))
  }
  const serverOrder = async (ids) => {
    const positions = await positionsOf(ids)
    return [...ids].sort((a, b) => (positions.get(a) ?? 0) - (positions.get(b) ?? 0))
  }

  const parent = await make('SUBL Groceries')
  const milk = await make('SUBL Milk')
  const bread = await make('SUBL Bread')
  const apples = await make('SUBL Apples')
  const eggs = await make('SUBL Eggs')
  const names = new Map([[milk.id, 'SUBL Milk'], [bread.id, 'SUBL Bread'], [apples.id, 'SUBL Apples'], [eggs.id, 'SUBL Eggs']])
  for (const child of [milk, bread, apples, eggs]) await relate(parent.id, child.id)
  await setPosition(eggs.id, 100)
  await setPosition(milk.id, 200)
  await setPosition(apples.id, 300)
  await setPosition(bread.id, 400)

  const row = (id) => page.locator(`[data-task-id="${id}"]`).first()
  const card = () => row(parent.id)
  const shownTitles = async () => (await card().locator('[data-subtask-title]').evaluateAll((els) => els.map((el) => el.querySelector('span')?.textContent ?? '')))
  const openCard = async () => {
    await h.goto(`/project/${project}`)
    await h.dismiss()
    await h.wait(500)
    await row(parent.id).scrollIntoViewIfNeeded()
    await row(parent.id).click({ position: { x: 200, y: 12 } })
    await h.wait(1200)
  }
  const subtaskMenu = async (id) => {
    await card().locator(`[data-subtask-title="${id}"]`).click({ button: 'right' })
    await h.wait(300)
  }
  const sortMenu = async () => {
    await card().getByRole('button', { name: 'Order and done subtasks' }).click()
    await h.wait(300)
  }
  const ids4 = [milk.id, bread.id, apples.id, eggs.id]

  try {
    // ---- A. Order from positions ---------------------------------------------------------------
    await openCard()
    const first = await until(shownTitles, (v) => v.length === 4 && v[0] === 'SUBL Eggs')
    await h.assert('A: the card lists the subtasks by their table-view positions', {
      ok: JSON.stringify(first) === JSON.stringify(['SUBL Eggs', 'SUBL Milk', 'SUBL Apples', 'SUBL Bread']),
      detail: first.join(' | '),
    })
    const header = await card().getByText(/^Subtasks · /).textContent().catch(() => '')
    await h.assert('A: the section header counts done and all', { ok: header === 'Subtasks · 0 of 4', detail: header })
    await h.capture('order')

    // ---- B. A drag writes one position ---------------------------------------------------------
    const before = h.requests().length
    await card().locator(`[data-subtask-row="${bread.id}"]`).hover()
    await h.wait(200)
    await h.drag(`[data-subtask-row="${bread.id}"] [aria-hidden="true"].cursor-grab`, `[data-subtask-row="${eggs.id}"]`)
    const afterDrag = await until(() => serverOrder(ids4), (v) => v[0] === bread.id)
    await h.assert('B: the dragged subtask is first on the server', { ok: afterDrag[0] === bread.id, detail: afterDrag.map((id) => names.get(id)).join(' | ') })
    await h.wait(400)
    const writes = h.requests(before).filter((r) => r.method === 'PUT' && /\/tasks\/\d+\/position/.test(r.url))
    await h.assert('B: the drag wrote one position', { ok: writes.length === 1 && writes[0].url.includes(`/tasks/${bread.id}/position`), detail: writes.map((r) => r.url).join(' ') })
    const dragPositions = await positionsOf(ids4)
    await h.assert('B: it took the middle before the first (half of its position)', { ok: dragPositions.get(bread.id) === 50, detail: String(dragPositions.get(bread.id)) })
    await h.assert('B: the card shows the new order', { ok: (await shownTitles())[0] === 'SUBL Bread', detail: (await shownTitles()).join(' | ') })

    // ---- C. Sort A to Z ------------------------------------------------------------------------
    await sortMenu()
    await h.capture('sort-menu')
    await page.getByRole('menuitem', { name: 'Sort A to Z' }).click()
    const sorted = await until(() => serverOrder(ids4), (v) => v[0] === apples.id && v[3] === milk.id)
    await h.assert('C: Sort A to Z renumbers the list by title on the server', {
      ok: JSON.stringify(sorted) === JSON.stringify([apples.id, bread.id, eggs.id, milk.id]),
      detail: sorted.map((id) => names.get(id)).join(' | '),
    })
    await h.wait(400)
    await h.assert('C: and the card shows it', { ok: (await shownTitles()).join(',') === 'SUBL Apples,SUBL Bread,SUBL Eggs,SUBL Milk', detail: (await shownTitles()).join(' | ') })

    // ---- D. Keep done at the end ---------------------------------------------------------------
    await h.dismiss()
    await h.api('PATCH', `/tasks/${apples.id}`, { done: true })
    await openCard()
    const inPlace = await until(shownTitles, (v) => v.length === 4)
    await h.assert('D: by default a done subtask stays in its place', { ok: inPlace[0] === 'SUBL Apples', detail: inPlace.join(' | ') })
    await sortMenu()
    await page.getByRole('menuitemcheckbox', { name: 'Keep done at the end' }).click()
    await h.wait(500)
    const atEnd = await shownTitles()
    await h.assert('D: Keep done at the end moves it under the others', { ok: atEnd.join(',') === 'SUBL Bread,SUBL Eggs,SUBL Milk,SUBL Apples', detail: atEnd.join(' | ') })
    await h.assert('D: under a Done heading', (await card().getByRole('heading', { name: 'Done' }).count()) === 1)
    await h.capture('done-at-end')

    // ---- E. The add field finds, Untick reopens ------------------------------------------------
    await card().locator('button[data-prop="checklist"]').click()
    await h.wait(300)
    await h.type('appl')
    await h.wait(300)
    const found = await card().locator('[data-subtask-matches] li').allTextContents()
    await h.assert('E: the add field lists the done subtask that matches, with Untick', { ok: found.length === 1 && found[0].includes('SUBL Apples') && found[0].includes('Untick'), detail: found.join(' | ') })
    await h.capture('find')
    await card().getByRole('button', { name: 'Untick SUBL Apples' }).click()
    const reopened = await until(async () => (await h.api('GET', `/tasks/${apples.id}`)).done, (v) => v === false)
    await h.assert('E: Untick reopens it on the server', reopened === false)
    const field = await card().getByPlaceholder('Add or find a subtask').inputValue()
    await h.assert('E: and clears the field', field === '')
    await h.type('SUBL Cheese')
    await h.key('Enter')
    const subtasksNow = async () => ((await h.api('GET', `/tasks/${parent.id}`)).related_tasks?.subtask ?? [])
    const withCheese = await until(subtasksNow, (v) => v.some((t) => t.title === 'SUBL Cheese'))
    const cheese = withCheese.find((t) => t.title === 'SUBL Cheese')
    if (cheese) {
      made.push(cheese)
      names.set(cheese.id, 'SUBL Cheese')
      const all = [...ids4, cheese.id]
      const last = await until(() => serverOrder(all), (v) => v[v.length - 1] === cheese.id)
      await h.assert('E: a subtask added in the card goes to the end on the server', { ok: last[last.length - 1] === cheese.id, detail: last.map((id) => names.get(id)).join(' | ') })
      const shownNow = await until(shownTitles, (v) => v[v.length - 1] === 'SUBL Cheese', 20)
      await h.assert('E: and last in the card', { ok: shownNow[shownNow.length - 1] === 'SUBL Cheese', detail: shownNow.join(' | ') })
    } else {
      await h.assert('E: a subtask added in the card reaches the server', false)
    }
    await h.wait(300)

    // ---- F. Row menu: Move to top, Duplicate ---------------------------------------------------
    await subtaskMenu(milk.id)
    const offered = await page.locator('[role="menu"]:popover-open [role="menuitem"]').allTextContents()
    await h.assert('F: the menu offers Move to top and Duplicate', { ok: offered.some((s) => s.startsWith('Move to top')) && offered.some((s) => s.startsWith('Duplicate')), detail: offered.join(' | ') })
    await h.capture('row-menu')
    await page.getByRole('menuitem', { name: 'Move to top' }).click()
    const topped = await until(() => serverOrder(ids4), (v) => v[0] === milk.id)
    await h.assert('F: Move to top writes it before the others', { ok: topped[0] === milk.id, detail: topped.map((id) => names.get(id)).join(' | ') })
    await h.wait(500)
    // Apples sits in the middle (Milk, Apples, Bread, Eggs), so its copy has somewhere to go.
    await subtaskMenu(apples.id)
    await page.getByRole('menuitem', { name: /^Duplicate/ }).click()
    const subtasksOf = async () => ((await h.api('GET', `/tasks/${parent.id}`)).related_tasks?.subtask ?? [])
    const withCopy = await until(subtasksOf, (v) => v.filter((t) => t.title === 'SUBL Apples').length === 2)
    const copy = withCopy.find((t) => t.title === 'SUBL Apples' && t.id !== apples.id)
    if (copy) made.push(copy)
    await h.assert('F: Duplicate makes a copy under the same parent', !!copy)
    if (copy) {
      const all = [...ids4, copy.id]
      const placed = await until(() => serverOrder(all), (v) => v.indexOf(copy.id) === v.indexOf(apples.id) + 1)
      await h.assert('F: the copy goes right after its original', { ok: placed.indexOf(copy.id) === placed.indexOf(apples.id) + 1, detail: placed.map((id) => names.get(id) ?? 'copy').join(' | ') })
    }

    // ---- G. Reading the open card again --------------------------------------------------------
    const mayaLogin = await ensureExtraUser('uimaya', 'Maya')
    const maya = createApi(mayaLogin.jwt)
    const started = Date.now()
    const butter = await make('SUBL Butter', maya)
    await relate(parent.id, butter.id, maya)
    const arrived = await until(shownTitles, (v) => v.includes('SUBL Butter'), 100, 250)
    const seconds = Math.round((Date.now() - started) / 1000)
    await h.assert('G: a subtask made elsewhere appears while the card stays open', { ok: arrived.includes('SUBL Butter'), detail: `${seconds} s` })
    await h.assert('G: within about 20 seconds', { ok: seconds <= 22, detail: `${seconds} s` })
    const by = await card().locator(`[data-subtask-title="${butter.id}"] [data-subtask-added-by]`).textContent().catch(() => '')
    await h.assert('G: it says who made it', { ok: by === 'Added by Maya', detail: by || 'no name' })
    await h.capture('arrival')

    // Back to the default, so the synced preferences keep no entry for a deleted task.
    await sortMenu()
    await page.getByRole('menuitemcheckbox', { name: 'Keep done at the end' }).click()
    await h.wait(500)
  } finally {
    await h.dismiss().catch(() => {})
    for (const task of made.reverse()) await h.api('DELETE', `/tasks/${task.id}`).catch(() => {})
  }
}
