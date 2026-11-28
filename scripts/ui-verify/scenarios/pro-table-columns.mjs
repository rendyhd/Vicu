// pro-table-columns: Pro's task table (docs/pro.md, Table; cross-app semantics 3.8 `table_columns`).
//
//   A. The table shows the usual columns, without Reminder. Columns ticks Reminder: the header
//      appears, a task's earliest reminder shows in it, and the list stores `table_columns`.
//      Unticking Project takes that column away; Usual columns puts them back.
//   B. Sorting by several columns in the order they were clicked: Priority twice (highest first),
//      then Reminder; the headers say 1 and 2. A third click on Reminder takes it out again.
//   C. The reset button clears the sort, and the rows are in the list's own order again.
//
// Its own throwaway project, tasks and list, all removed at the end; Pro is turned off again.

export const meta = {
  id: 'PROTC',
  wave: null,
  destructive: true,
  title: 'Pro table: choose columns, a Reminder column, sort by several columns in click order, reset',
}

const LIST_ID = 'protc-list'
const LIST_NAME = 'PROTC table'

export default async function run(h) {
  const page = h.page
  await h.resize(1400, 900)
  await h.dismiss()

  const items = (value) => (Array.isArray(value) ? value : value?.items ?? [])
  const dayAt = (days, hours, minutes = 0) => {
    const d = new Date()
    return new Date(d.getFullYear(), d.getMonth(), d.getDate() + days, hours, minutes, 0).toISOString()
  }
  const cleanProjects = async () => {
    for (const project of items(await h.api('GET', '/projects?per_page=200').catch(() => []))) {
      if (String(project.title).startsWith('PROTC')) await h.api('DELETE', `/projects/${project.id}`).catch(() => {})
    }
  }
  const order = () => page.locator('[data-table-task-id]').evaluateAll((rows) => rows.map((row) => Number(row.getAttribute('data-table-task-id'))))
  const headers = () => page.locator('[data-task-table] thead th').evaluateAll((cells) => cells.map((cell) => cell.querySelector('[data-sort-column]')?.getAttribute('data-sort-column')))
  const until = async (fn, timeout = 6000) => {
    const end = Date.now() + timeout
    let last
    while (Date.now() < end) {
      last = await fn().catch(() => undefined)
      if (last) return last
      await h.wait(150)
    }
    return last
  }
  const storedColumns = async () => {
    const lists = await page.evaluate(() => window.api.getCustomLists())
    return (Array.isArray(lists) ? lists : []).find((list) => list.id === LIST_ID)?.filter?.table_columns
  }

  await cleanProjects()
  try {
    const project = await h.api('PUT', '/projects', { title: 'PROTC Table' }).catch(() => h.api('POST', '/projects', { title: 'PROTC Table' }))
    const make = (title, priority, due, reminder) =>
      h.api('POST', `/projects/${project.id}/tasks`, { title, priority, due_date: due, ...(reminder ? { reminders: [{ reminder }] } : {}) })
    // The list sorts by due date: B and C (tomorrow), A (in two days), D (in three).
    const a = await make('PROTC a', 3, dayAt(2, 23, 59), dayAt(1, 10))
    const b = await make('PROTC b', 1, dayAt(1, 23, 59), null)
    const c = await make('PROTC c', 3, dayAt(1, 23, 59), dayAt(3, 9))
    const d = await make('PROTC d', 1, dayAt(3, 23, 59), null)

    await page.evaluate(() => window.api.saveConfigPatch({ pro_enabled: true, pro_onboarding_seen: true }))
    await page.evaluate(({ id, name, projectId }) => window.api.upsertCustomList({
      id,
      name,
      icon: '',
      filter: {
        project_ids: [projectId], project_filter_mode: 'include', add_to_project_id: 0,
        sort_by: 'due_date', order_by: 'asc', due_date_filter: 'all',
        priority_filter: [], label_ids: [], include_done: false, include_today_all_projects: false,
      },
    }), { id: LIST_ID, name: LIST_NAME, projectId: project.id })
    // The window reads Pro and the list again.
    await page.reload()
    await h.wait(1500)
    await page.keyboard.press('F5')
    await h.wait(1200)

    await h.goto(`/list/${LIST_ID}`)
    await h.wait(800)
    await page.getByRole('radio', { name: 'Table' }).click()
    const listOrder = [b.id, c.id, a.id, d.id]
    await until(async () => (await order()).length === 4)

    // ---- A. Columns ---------------------------------------------------------------------------
    await h.assert('A: the usual columns, without Reminder', {
      ok: JSON.stringify(await headers()) === JSON.stringify(['title', 'project', 'due', 'start', 'estimate', 'priority', 'flag']),
      detail: JSON.stringify(await headers()),
    })
    await page.getByRole('button', { name: 'Columns' }).click()
    await page.getByRole('menuitemcheckbox', { name: 'Reminder' }).click()
    await h.capture('columns-menu')
    await page.getByRole('menuitemcheckbox', { name: 'Project' }).click()
    await page.keyboard.press('Escape')
    const withReminder = await until(async () => {
      const now = await headers()
      return now.includes('reminder') && !now.includes('project') ? now : undefined
    })
    await h.assert('A: Reminder is shown and Project is gone, in the table\'s order', {
      ok: JSON.stringify(withReminder) === JSON.stringify(['title', 'due', 'start', 'reminder', 'estimate', 'priority', 'flag']),
      detail: JSON.stringify(withReminder ?? await headers()),
    })
    const columnIndex = (await headers()).indexOf('reminder')
    const reminderText = await page.locator(`[data-table-task-id="${a.id}"] td`).nth(columnIndex).innerText()
    await h.assert('A: task a shows its reminder (tomorrow)', { ok: /tomorrow/i.test(reminderText), detail: reminderText })
    const emptyText = await page.locator(`[data-table-task-id="${b.id}"] td`).nth(columnIndex).innerText()
    await h.assert('A: a task without a reminder shows nothing there', { ok: emptyText.trim() === '', detail: emptyText })
    const stored = await until(async () => {
      const value = await storedColumns()
      return Array.isArray(value) && value.includes('reminder') ? value : undefined
    })
    await h.assert('A: the list stores table_columns', { ok: JSON.stringify(stored) === JSON.stringify(['due', 'start', 'reminder', 'estimate', 'priority', 'flag']), detail: JSON.stringify(stored) })

    // ---- B. Sort by several columns -----------------------------------------------------------
    await h.assert('B: unsorted, the rows are in the list\'s order', { ok: JSON.stringify(await order()) === JSON.stringify(listOrder), detail: JSON.stringify(await order()) })
    const sortBy = (column) => page.locator(`[data-sort-column="${column}"]`).click()
    await sortBy('priority')
    await sortBy('priority')
    const byPriority = [c.id, a.id, b.id, d.id]
    await h.assert('B: Priority twice: highest first, ties in the list\'s order', { ok: JSON.stringify(await order()) === JSON.stringify(byPriority), detail: JSON.stringify(await order()) })
    await sortBy('reminder')
    const thenReminder = [a.id, c.id, b.id, d.id]
    await h.assert('B: then Reminder: within a priority, the earliest reminder first, none last', { ok: JSON.stringify(await order()) === JSON.stringify(thenReminder), detail: JSON.stringify(await order()) })
    const places = await page.locator('[data-sort-place]').allInnerTexts()
    await h.assert('B: the two sorting headers say 1 and 2', { ok: JSON.stringify(places) === JSON.stringify(['2', '1']) || JSON.stringify(places.sort()) === JSON.stringify(['1', '2']), detail: JSON.stringify(places) })
    await h.capture('sorted-two-keys')
    await sortBy('reminder')
    await sortBy('reminder')
    await h.assert('B: a third click takes Reminder out of the sort', { ok: JSON.stringify(await order()) === JSON.stringify(byPriority), detail: JSON.stringify(await order()) })

    // ---- C. Reset -----------------------------------------------------------------------------
    await page.locator('[data-reset-sort]').click()
    await h.assert('C: reset puts the rows back in the list\'s order', { ok: JSON.stringify(await order()) === JSON.stringify(listOrder), detail: JSON.stringify(await order()) })
    await h.assert('C: the reset button goes away with the sort', (await page.locator('[data-reset-sort]').count()) === 0)

    await page.getByRole('button', { name: 'Columns' }).click()
    await page.getByRole('menuitem', { name: 'Usual columns' }).click()
    const usual = await until(async () => ((await storedColumns()) === undefined && !(await headers()).includes('reminder') ? true : undefined))
    await h.assert('A: Usual columns goes back to the default and removes table_columns', !!usual)
  } finally {
    await h.dismiss().catch(() => {})
    await page.evaluate((id) => window.api.deleteCustomList(id), LIST_ID).catch(() => {})
    await cleanProjects()
    await page.evaluate(() => {
      try { localStorage.removeItem('vicu-pro-list-table') } catch {}
    }).catch(() => {})
    await page.evaluate(() => window.api.saveConfigPatch({ pro_enabled: false })).catch(() => {})
  }
}
