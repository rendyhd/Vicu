// OT (rendyhd/Vicu#80): opening a task from Quick find always shows it, whatever list it is in.
// Throwaway project "OT Shed", a label "OT Work" and tasks titled "OT ..."; Work and Personal turned
// on in Personal for part 5 (put back as it was afterwards).
//
//   1. A recently completed task: the Logbook opens it in its card, and the card can be edited.
//   2. A completed task beyond the first Logbook page: the Logbook loads on to it and opens it in view.
//   3. A subtask (hidden in its project's list): its parent's row opens it under it.
//   4. An open subtask of a completed parent (in no list): it opens in a card of its own; Escape closes it.
//   5. A work task while the device shows Personal: the project lists it anyway and opens it.
//   6. axe on the card of its own.
// Removes everything it made.
export const meta = {
  id: 'OT',
  wave: 9,
  title: 'Opening a task from Quick find: done, older, subtask, no list, other mode',
}

const list = (value) => (Array.isArray(value) ? value : (value?.items ?? []))
const FILLERS = 55 // one Logbook page is 50 rows

export default async function run(h) {
  const page = h.page
  await h.resize(1280, 820)
  await h.dismiss()

  const retry = async (fn, tries = 8) => {
    for (let i = 0; ; i++) {
      try {
        return await fn()
      } catch (error) {
        if (i >= tries - 1) throw error
        await h.wait(400)
      }
    }
  }
  const waitFor = async (fn, tries = 60, gap = 250) => {
    for (let i = 0; i < tries; i++) {
      const value = await fn()
      if (value) return value
      await h.wait(gap)
    }
    return null
  }
  const noSerious = (violations) => violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')

  const cleanStale = async () => {
    for (let round = 0; round < 3; round++) {
      const found = list(await h.api('GET', '/tasks?q=OT&per_page=500').catch(() => [])).filter((task) => String(task.title).startsWith('OT '))
      if (found.length === 0) break
      for (const task of found) await h.api('DELETE', `/tasks/${task.id}`).catch(() => {})
    }
    for (const project of list(await h.api('GET', '/projects?per_page=200').catch(() => []))) {
      if (project.title === 'OT Shed') await h.api('DELETE', `/projects/${project.id}`).catch(() => {})
    }
    for (const label of list(await h.api('GET', '/labels?per_page=200').catch(() => []))) {
      if (label.title === 'OT Work') await h.api('DELETE', `/labels/${label.id}`).catch(() => {})
    }
  }
  const create = (projectId, title) => retry(() => h.api('POST', `/projects/${projectId}/tasks`, { title }))
  const complete = (id) => retry(() => h.api('PATCH', `/tasks/${id}`, { done: true }))
  const makeSubtask = (parentId, childId) =>
    h.api('PUT', `/tasks/${parentId}/relations`, { other_task_id: childId, relation_kind: 'subtask' })
      .catch(() => h.api('POST', `/tasks/${parentId}/relations`, { other_task_id: childId, relation_kind: 'subtask' }))

  const config = () => page.evaluate(() => window.api.getConfig())
  const saveConfig = (patch) => page.evaluate((p) => window.api.saveConfigPatch(p), patch)
  const prefs = async () => (await page.evaluate(() => window.api.getSyncedPrefs()))?.values ?? {}
  const writePrefs = (values) => page.evaluate((v) => window.api.setSyncedPreferences(v), values)

  // Quick find: type the title, pick the result.
  const quickFind = async (title) => {
    await page.keyboard.press('Escape')
    const input = page.locator('aside input[aria-label="Quick find"]')
    await input.click()
    await input.fill('')
    await input.type(title, { delay: 10 })
    // The task's own result, not "Search all for ...", which holds the title too.
    // (The titles here hold no regular-expression characters.)
    const option = page.locator('[role="listbox"][aria-label="Quick find results"] [role="option"]').filter({ hasText: new RegExp(`^\\s*${title}`) }).first()
    await waitFor(async () => (await option.count()) > 0)
    await option.click()
  }
  const card = (id) => page.locator(`[data-task-card][data-task-id="${id}"]`)
  const inView = (locator) => locator.evaluate((el) => {
    const r = el.getBoundingClientRect()
    return r.top >= 0 && r.top < window.innerHeight && r.bottom > 0
  })

  await cleanStale()
  const configBefore = await config()
  const prefsBefore = await prefs()

  try {
    // --- Setup ----------------------------------------------------------------------------------------
    const shed = await retry(() => h.api('POST', '/projects', { title: 'OT Shed' }))
    // 2: completed first, then enough newer completions to push it off the first Logbook page.
    const older = await create(shed.id, 'OT Oil the hinges')
    await complete(older.id)
    await h.wait(1100)
    for (let i = 1; i <= FILLERS; i++) {
      const filler = await create(shed.id, `OT filler ${String(i).padStart(2, '0')}`)
      await complete(filler.id)
    }
    await h.wait(1100)
    // 1: the newest completion.
    const recent = await create(shed.id, 'OT Sharpen the axe')
    await complete(recent.id)
    // 3: an open subtask of an open parent.
    const door = await create(shed.id, 'OT Fix the door')
    const hinge = await create(shed.id, 'OT Buy a new hinge')
    await makeSubtask(door.id, hinge.id)
    // 4: an open subtask of a completed parent: in no list.
    const fence = await create(shed.id, 'OT Paint the fence')
    const boards = await create(shed.id, 'OT Sand the boards')
    await makeSubtask(fence.id, boards.id)
    await complete(fence.id)
    // 5: a work task.
    const label = await retry(() => h.api('PUT', '/labels', { title: 'OT Work' }).catch(() => h.api('POST', '/labels', { title: 'OT Work' })))
    const wood = await create(shed.id, 'OT Stack the wood')
    await retry(() => h.api('PUT', `/tasks/${wood.id}/labels`, { label_id: label.id }).catch(() => h.api('POST', `/tasks/${wood.id}/labels`, { label_id: label.id })))

    await h.goto('/today')
    await h.wait(600)
    await page.keyboard.press('F5')
    await h.wait(1200)

    // --- 1. Recently completed -----------------------------------------------------------------------
    await quickFind('OT Sharpen the axe')
    const recentCard = card(recent.id)
    await waitFor(async () => (await recentCard.count()) === 1)
    await h.assert('1: a completed task opens in its card in the Logbook', async () => ({
      ok: (await recentCard.count()) === 1
        && (await page.evaluate(() => location.hash)).includes('/logbook')
        && (await page.locator('dialog[open]').count()) === 0
        && (await inView(recentCard)),
      detail: await page.evaluate(() => location.hash),
    }))
    await h.assert('1: its card can be edited (the notes field is there)', async () => ({
      ok: (await recentCard.locator('[contenteditable="true"]').count()) > 0,
    }))
    await page.mouse.move(5, 5)
    await h.capture('done-recent', { clip: page.locator('main') })

    // A Logbook row opens by a click too.
    await page.keyboard.press('Escape')
    await waitFor(async () => (await recentCard.count()) === 0)
    const recentRow = page.locator(`main [data-task-id="${recent.id}"]`)
    await recentRow.locator('.text-task-title').first().click()
    await h.assert('1: a click on a Logbook row opens its card', async () => ({
      ok: (await waitFor(async () => (await recentCard.count()) === 1)) !== null,
    }))
    await page.keyboard.press('Escape')

    // --- 2. Beyond the first page --------------------------------------------------------------------
    await quickFind('OT Oil the hinges')
    const olderCard = card(older.id)
    await waitFor(async () => (await olderCard.count()) === 1)
    await h.assert('2: a completed task beyond the first page: the Logbook loads on to it and opens it in view', async () => ({
      ok: (await olderCard.count()) === 1 && (await page.locator('dialog[open]').count()) === 0 && (await inView(olderCard)),
      detail: `rows loaded: ${await page.locator('main [data-task-id]').count()}`,
    }))
    await page.mouse.move(5, 5)
    await h.capture('done-older', { clip: page.locator('main') })
    await page.keyboard.press('Escape')

    // --- 3. A subtask --------------------------------------------------------------------------------
    await quickFind('OT Buy a new hinge')
    const hingeCard = card(hinge.id)
    await waitFor(async () => (await hingeCard.count()) === 1)
    await h.assert("3: a subtask opens under its parent's row in the project", async () => {
      const parentRow = page.locator(`main [data-task-id="${door.id}"]`)
      return {
        ok: (await hingeCard.count()) === 1
          && (await page.evaluate(() => location.hash)).includes(`/project/`)
          && (await parentRow.count()) === 1
          && (await page.locator('dialog[open]').count()) === 0,
        detail: await page.evaluate(() => location.hash),
      }
    })
    await page.mouse.move(5, 5)
    await h.capture('subtask', { clip: page.locator('main') })
    await page.keyboard.press('Escape')

    // --- 4. In no list: a card of its own ------------------------------------------------------------
    await quickFind('OT Sand the boards')
    const dialog = page.locator('dialog[open]')
    const boardsCard = dialog.locator(`[data-task-card][data-task-id="${boards.id}"]`)
    await waitFor(async () => (await boardsCard.count()) === 1, 80)
    await h.assert('4: a task no list shows opens in a card of its own', async () => ({
      ok: (await boardsCard.count()) === 1,
      detail: `dialogs: ${await dialog.count()}`,
    }))
    await page.mouse.move(5, 5)
    await h.capture('own-card')
    // Known and not from this card: the Subtasks chip of a task without subtasks reads "Subtasks" but
    // is named "Add subtask" (TaskCardBar), on every card.
    const violations = noSerious(await h.axe('dialog[open]', { label: 'the card of its own' }))
      .filter((v) => !(v.id === 'label-content-name-mismatch' && v.targets.every((target) => target.includes('data-prop="checklist"'))))
    await h.assert('6: no serious axe findings on the card of its own', async () => ({
      ok: violations.length === 0,
      detail: violations.map((v) => v.id).join(', '),
    }))
    await page.keyboard.press('Escape')
    await h.assert('4: Escape closes the card of its own', async () => ({
      ok: (await waitFor(async () => (await page.locator('dialog[open]').count()) === 0, 20)) !== null,
    }))

    // --- 5. The other mode ---------------------------------------------------------------------------
    await writePrefs({ 'work.label': label.id })
    await saveConfig({ work_mode_enabled: true })
    await waitFor(async () => (await prefs())['work.label'] === label.id)
    // The window reads a config changed behind its back once it loads again.
    await page.reload()
    await h.wait(1500)
    // and its lists from the server, not from the copy it saved before the throwaway project existed.
    await page.keyboard.press('F5')
    await h.wait(1300)
    const personal = page.locator('[data-work-mode="personal"]')
    await waitFor(async () => (await personal.count()) === 1)
    await personal.click()
    await waitFor(async () => (await personal.getAttribute('aria-checked')) === 'true')
    await h.goto(`/project/${shed.id}`)
    const doorRow = page.locator(`main [data-task-id="${door.id}"]`)
    await waitFor(async () => (await doorRow.count()) === 1)
    const woodRow = page.locator(`main [data-task-id="${wood.id}"]`)
    await h.assert('5: in Personal, the project lists its personal task and holds the work task back', async () => ({ ok: (await doorRow.count()) === 1 && (await woodRow.count()) === 0 }))
    await h.goto('/today')
    await h.wait(400)
    await quickFind('OT Stack the wood')
    const woodCard = card(wood.id)
    await waitFor(async () => (await woodCard.count()) === 1)
    await h.assert('5: opened from Quick find, the project lists the work task and opens it', async () => ({
      ok: (await woodCard.count()) === 1 && (await page.locator('dialog[open]').count()) === 0,
      detail: JSON.stringify({ hash: await page.evaluate(() => location.hash), cards: await woodCard.count(), dialogs: await page.locator('dialog[open]').count(), rows: await page.locator(`main [data-task-id="${wood.id}"]`).count() }),
    }))
    await h.capture('other-mode', { clip: page.locator('main') })
    await page.keyboard.press('Escape')
    await h.goto('/today')
    await h.wait(300)
    await h.goto(`/project/${shed.id}`)
    await waitFor(async () => (await doorRow.count()) === 1)
    await h.assert('5: once the view is left and opened again, the work task is held back again', async () => ({
      ok: (await doorRow.count()) === 1 && (await woodRow.count()) === 0,
    }))
  } finally {
    await page.keyboard.press('Escape').catch(() => {})
    await saveConfig({
      work_mode_enabled: configBefore?.work_mode_enabled ?? false,
      work_mode: configBefore?.work_mode ?? 'all',
    }).catch(() => {})
    await writePrefs({ 'work.label': prefsBefore['work.label'] ?? null }).catch(() => {})
    await cleanStale()
  }
}
