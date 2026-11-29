// subtask-drag-out (cross-app semantics 24.6): a subtask dragged out from under its parent is a task
// of its own again. Uses its own throwaway tasks in the Inbox and deletes them at the end.
//
//   A. In the open card, a subtask dragged inside the card still reorders and keeps its parent; the
//      chip "Out of “...”" shows only once the pointer leaves the card, and dropping there takes the
//      subtask out of the parent on the server. The toast's Undo puts it back.
//   B. A card with one subtask: its grip is there (nothing to reorder, but it can still be dragged
//      out), and the drag out takes it out.
//   C. With subtasks shown under their parent in lists, a nested row dropped among its sibling rows
//      stays a subtask; dropped on the edge of a row of the list, the chip says so and the drop
//      takes it out of the parent.
export const meta = {
  id: 'SDO',
  wave: 3,
  title: 'Dragging a subtask out from under its parent (cross-app semantics 24.6)',
}

export default async function run(h) {
  const page = h.page
  await h.resize(1280, 820)
  await h.dismiss()

  // Tasks an earlier run left behind.
  const earlier = await h.api('GET', '/tasks?s=SDO&per_page=100').catch(() => null)
  for (const task of Array.isArray(earlier) ? earlier : (earlier?.items ?? [])) {
    if (typeof task.title === 'string' && task.title.startsWith('SDO ')) await h.api('DELETE', `/tasks/${task.id}`).catch(() => {})
  }

  const made = []
  const make = async (title) => {
    const task = await h.api('POST', `/projects/${h.ids.inbox}/tasks`, { title })
    made.push(task)
    return task
  }
  const relate = (parent, child) => h.api('PUT', `/tasks/${parent}/relations`, { other_task_id: child, relation_kind: 'subtask' })
    .catch(() => h.api('POST', `/tasks/${parent}/relations`, { other_task_id: child, relation_kind: 'subtask' }))
  const parentsOf = async (id) => ((await h.api('GET', `/tasks/${id}`)).related_tasks?.parenttask ?? []).map((t) => t.id)
  const until = async (read, ok, tries = 24) => {
    let value = await read()
    for (let i = 0; i < tries && !ok(value); i++) {
      await h.wait(250)
      value = await read()
    }
    return value
  }
  const row = (id) => page.locator(`[data-task-id="${id}"]`).first()
  const toastText = async () => (await page.locator('[data-toast-kind]').allTextContents()).join(' | ')
  const hint = () => page.locator('[data-drop-hint="leave-parent"]')
  const inbox = async () => {
    await h.goto(`/project/${h.ids.home}`)
    await h.goto('/inbox')
    await h.dismiss()
    await h.wait(500)
  }
  const openCard = async (id) => {
    await row(id).click({ position: { x: 200, y: 12 } })
    await h.wait(900)
  }
  // The grip of a subtask row in the open card shows on hover.
  const grip = async (id) => {
    const subrow = page.locator(`[data-subtask-row="${id}"]`).first()
    await subrow.hover()
    await h.wait(200)
    const handle = subrow.locator('button.cursor-grab')
    return { subrow, handle }
  }

  const parent = await make('SDO parent')
  const first = await make('SDO first')
  const second = await make('SDO second')
  const lone = await make('SDO lone parent')
  const loneChild = await make('SDO lone child')
  const neighbour = await make('SDO neighbour')
  try {
    await relate(parent.id, first.id)
    await relate(parent.id, second.id)
    await relate(lone.id, loneChild.id)

    // ---- A. The open card ------------------------------------------------------------------
    await inbox()
    await openCard(parent.id)
    const { handle } = await grip(second.id)
    await h.assert('A: a subtask row in the card has a grip', (await handle.count()) === 1)
    const firstBox = await page.locator(`[data-subtask-row="${first.id}"]`).first().boundingBox()
    await h.drag(handle, { x: firstBox.x + firstBox.width / 2, y: firstBox.y + 2 }, { hold: true })
    await h.wait(250)
    await h.assert('A: inside the card there is no "out of" chip', (await hint().count()) === 0)
    await h.mouseUp()
    await h.wait(900)
    await h.assert('A: a drop inside the card keeps the parent', (await parentsOf(second.id)).includes(parent.id))

    const card = await row(parent.id).boundingBox()
    const { handle: handle2 } = await grip(second.id)
    await h.drag(handle2, { x: card.x + card.width / 2, y: card.y + card.height + 60 }, { hold: true })
    await h.wait(300)
    const chip = await hint().textContent().catch(() => null)
    await h.assert('A: outside the card the chip says it leaves the parent', { ok: chip?.includes('Out of “SDO parent”') === true, detail: chip ?? 'no chip' })
    await h.capture('card-drag-out')
    await h.mouseUp()
    const out = await until(() => parentsOf(second.id), (v) => v.length === 0)
    await h.assert('A: the drop takes it out of the parent on the server', { ok: out.length === 0, detail: JSON.stringify(out) })
    await h.assert('A: the other subtask stays', (await parentsOf(first.id)).includes(parent.id))
    await h.wait(400)
    await h.assert('A: the toast says it is a task of its own', { ok: (await toastText()).includes('“SDO second” is a task of its own again'), detail: await toastText() })
    await page.getByRole('button', { name: 'Undo', exact: true }).last().click()
    const back = await until(() => parentsOf(second.id), (v) => v.includes(parent.id))
    await h.assert('A: Undo puts it back under the parent', back.includes(parent.id))

    // ---- B. One subtask ----------------------------------------------------------------------
    await inbox()
    await openCard(lone.id)
    const { handle: loneHandle } = await grip(loneChild.id)
    await h.assert('B: a lone subtask still has a grip', (await loneHandle.count()) === 1)
    const loneCard = await row(lone.id).boundingBox()
    await h.drag(loneHandle, { x: loneCard.x + loneCard.width / 2, y: loneCard.y + loneCard.height + 60 }, { hold: true })
    await h.wait(300)
    await h.assert('B: the chip shows outside the card', (await hint().count()) === 1)
    await h.mouseUp()
    const loneOut = await until(() => parentsOf(loneChild.id), (v) => v.length === 0)
    await h.assert('B: the drop takes it out', loneOut.length === 0)

    // ---- C. Nested rows in a list -----------------------------------------------------------
    await page.evaluate(() => window.api.saveConfigPatch({ subtask_display: 'expandable' }))
    await page.reload()
    await h.wait(1200)
    await inbox()
    const expand = row(parent.id).locator('button[aria-expanded]').first()
    await expand.click()
    await h.wait(600)
    const nested = (id) => page.locator(`[data-task-id="${id}"]`).first()
    await h.assert('C: the parent shows its subtasks under it', (await nested(first.id).count()) === 1 && (await nested(second.id).count()) === 1)
    // Among the siblings: stays.
    const sibling = await nested(first.id).boundingBox()
    await h.drag(`[data-task-id="${second.id}"]`, { x: sibling.x + sibling.width / 2, y: sibling.y + 3 }, { hold: true })
    await h.wait(250)
    await h.assert('C: among the sibling rows there is no "out of" chip', (await hint().count()) === 0)
    await h.mouseUp()
    await h.wait(900)
    await h.assert('C: and the drop keeps the parent', (await parentsOf(second.id)).includes(parent.id))
    // On the edge of a list row: out.
    const target = await row(neighbour.id).boundingBox()
    await h.drag(`[data-task-id="${second.id}"]`, { x: target.x + target.width / 2, y: target.y + target.height - 3 }, { hold: true })
    await h.wait(300)
    const listChip = await hint().textContent().catch(() => null)
    await h.assert('C: on a row\'s edge the chip says it leaves the parent', { ok: listChip?.includes('Out of “SDO parent”') === true, detail: listChip ?? 'no chip' })
    await h.capture('list-drag-out')
    await h.mouseUp()
    const listOut = await until(() => parentsOf(second.id), (v) => v.length === 0)
    await h.assert('C: the drop takes it out of the parent on the server', { ok: listOut.length === 0, detail: JSON.stringify(listOut) })
    await h.wait(800)
    await h.assert('C: it is a row of the list now', (await page.locator(`[data-task-id="${second.id}"]`).count()) === 1)
  } finally {
    await page.evaluate(() => window.api.saveConfigPatch({ subtask_display: 'inside_task' })).catch(() => {})
    for (const task of made) await h.api('DELETE', `/tasks/${task.id}`).catch(() => {})
  }
}
