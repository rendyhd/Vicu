// custom-list-reminders: the Reminder condition of a custom list (docs/cross-app-semantics-v1.md
// section 3.2).
//
//   A. "New list" has a Reminder field. A list with "Has a reminder" shows tasks, and every one of
//      them has a reminder on the server.
//   B. "No reminder" shows tasks, none of which has a reminder on the server.
//   C. Sort by Reminder: "Has a reminder" in "Soonest first" and "Latest first" follows each task's
//      earliest reminder time (section 3.6), worked out here from what the server holds.
//
// It syncs a custom list, so it is destructive (the harness re-seeds after it) and deletes the list
// in a finally block. Run it alone: --scenario custom-list-reminders.

export const meta = {
  id: 'CLR',
  wave: null,
  destructive: true,
  title: 'Custom list Reminder condition and sort: has a reminder, no reminder, sorted by reminder',
}

const LIST_NAME = 'Harness reminders'

export default async function run(h) {
  const page = h.page
  const nav = page.locator('nav[aria-label="Custom lists"]')
  const listButton = nav.getByRole('button', { name: LIST_NAME })
  const dialog = page.locator('dialog[open]')
  const until = async (fn, timeout = 8000) => {
    const end = Date.now() + timeout
    let last
    while (Date.now() < end) {
      last = await fn().catch(() => undefined)
      if (last) return last
      await h.wait(200)
    }
    return last
  }
  const shownIds = async () =>
    (await page.locator('main [data-task-id]').evaluateAll((els) => els.map((el) => Number(el.getAttribute('data-task-id')))))
      .filter((id, index, all) => all.indexOf(id) === index && id > 0)
  const select = (label) => dialog.getByLabel(label, { exact: true })

  // What the server holds: the open tasks with and without a reminder.
  const open = await h.api('GET', `/tasks?filter=${encodeURIComponent('done = false')}&per_page=1000`)
  const tasks = Array.isArray(open) ? open : (open?.items ?? [])
  const withReminder = new Set(tasks.filter((t) => (t.reminders ?? []).length > 0).map((t) => t.id))
  if (withReminder.size === 0) {
    h.emit({ t: 'skip', id: meta.id, message: 'the seed has no task with a reminder: run node scripts/ui-verify/seed.mjs' })
    return
  }

  try {
    await h.resize(1280, 820)
    await h.goto('/inbox')

    // ---- A. Has a reminder --------------------------------------------------------------------
    await page.getByRole('button', { name: 'New list' }).click()
    await dialog.waitFor()
    await dialog.getByLabel('Name', { exact: true }).fill(LIST_NAME)
    await h.assert('A: the editor has a Reminder field', (await select('Reminder').count()) === 1)
    await select('Reminder').selectOption('any')
    await select('Reminder').scrollIntoViewIfNeeded()
    await h.capture('editor', { clip: { x: 0, y: 0, width: 1280, height: 820 } })
    const editorAxe = await h.axe('dialog[open]', { label: 'list editor' })
    await h.assert('A: the list editor has no serious accessibility problems', { ok: !editorAxe.some((v) => v.impact === 'serious' || v.impact === 'critical'), detail: editorAxe.map((v) => v.id).join(',') })
    await dialog.getByRole('button', { name: 'Create' }).click()
    await listButton.waitFor({ timeout: 8000 })
    await listButton.click()
    // The rows of the view before stay in the page while it cross-fades, so wait for the list's own.
    const has = await until(async () => {
      const ids = await shownIds()
      return ids.length > 0 && ids.every((id) => withReminder.has(id)) ? ids : undefined
    }) ?? await shownIds()
    await h.assert('A: Has a reminder shows tasks', { ok: has.length > 0, detail: JSON.stringify(has) })
    await h.assert('A: every task shown has a reminder on the server', {
      ok: has.every((id) => withReminder.has(id)),
      detail: `${JSON.stringify(has)} vs ${JSON.stringify([...withReminder])}`,
    })
    await h.wait(400)
    await h.capture('has-reminder', { clip: { x: 0, y: 0, width: 1280, height: 820 } })

    // ---- B. No reminder -----------------------------------------------------------------------
    await listButton.click({ button: 'right' })
    await page.getByRole('menuitem', { name: 'Edit' }).click()
    await dialog.waitFor()
    await h.assert('B: the editor opens with Has a reminder chosen', (await select('Reminder').inputValue()) === 'any')
    await select('Reminder').selectOption('none')
    await dialog.getByRole('button', { name: 'Save' }).click()
    const none = await until(async () => {
      const ids = await shownIds()
      return ids.length > 0 && ids.every((id) => !withReminder.has(id)) ? ids : undefined
    }) ?? await shownIds()
    await h.assert('B: No reminder shows tasks, none with a reminder on the server', {
      ok: none.length > 0 && none.every((id) => !withReminder.has(id)),
      detail: JSON.stringify(none),
    })
    await h.capture('no-reminder', { clip: { x: 0, y: 0, width: 1280, height: 820 } })

    // ---- C. Sort by reminder ------------------------------------------------------------------
    const ms = (value) => {
      const at = value ? Date.parse(value) : NaN
      return Number.isNaN(at) || at <= Date.parse('0001-01-02T00:00:00Z') ? null : at
    }
    const earliest = (task) => {
      const times = (task.reminders ?? []).map((r) => (r.relative_to
        ? (ms(task[r.relative_to]) === null ? null : ms(task[r.relative_to]) + (r.relative_period ?? 0) * 1000)
        : ms(r.reminder))).filter((t) => t !== null)
      return times.length ? Math.min(...times) : null
    }
    const soonest = tasks.filter((t) => withReminder.has(t.id) && earliest(t) !== null)
      .sort((a, b) => earliest(a) - earliest(b)).map((t) => t.id)
    const sortedBy = async (order, expected) => {
      await listButton.click({ button: 'right' })
      await page.getByRole('menuitem', { name: 'Edit' }).click()
      await dialog.waitFor()
      await select('Reminder').selectOption('any')
      await select('Sort by').selectOption('reminder')
      await select('Order').selectOption(order)
      if (order === 'asc') await h.capture('sort-editor', { clip: { x: 0, y: 0, width: 1280, height: 820 } })
      await dialog.getByRole('button', { name: 'Save' }).click()
      const want = JSON.stringify(expected)
      return await until(async () => {
        const ids = await shownIds()
        return JSON.stringify(ids) === want ? ids : undefined
      }) ?? await shownIds()
    }
    const asc = await sortedBy('asc', soonest)
    await h.assert('C: Soonest first follows the earliest reminder', { ok: soonest.length > 1 && JSON.stringify(asc) === JSON.stringify(soonest), detail: `${JSON.stringify(asc)} vs ${JSON.stringify(soonest)}` })
    await h.wait(400)
    await h.capture('sorted-soonest', { clip: { x: 0, y: 0, width: 1280, height: 820 } })
    const latest = [...soonest].reverse()
    const desc = await sortedBy('desc', latest)
    await h.assert('C: Latest first is the reverse', { ok: JSON.stringify(desc) === JSON.stringify(latest), detail: `${JSON.stringify(desc)} vs ${JSON.stringify(latest)}` })
  } finally {
    await h.dismiss().catch(() => {})
    if ((await listButton.count().catch(() => 0)) > 0) {
      await listButton.click({ button: 'right' }).catch(() => {})
      await page.getByRole('menuitem', { name: 'Delete' }).click().catch(() => {})
      await h.wait(800)
    }
  }
}
