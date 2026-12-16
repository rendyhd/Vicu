// same-day-reorder (rendyhd/Vicu-Mobile#143, cross-app semantics 12.4 and 24.6): in "Due date, then
// manual" the tasks with the same due date are put in order by hand. Uses a throwaway project
// "SDR list" with `SDR ` tasks and deletes it at the end.
//
//   A. Dragging the last task of a day to the top edge of its first one puts it first, on screen and
//      on the server, and makes no subtask.
//   B. Dropping it at the edge of a task of another day changes nothing and makes no subtask.
//   C. Alt+Shift+Up moves it among the tasks of that day; past another day it says why not.
//   D. On Today, which has no order of its own, a drop at the edge of a row makes no subtask.
export const meta = {
  id: 'SDR',
  wave: 4,
  title: 'Reorder tasks with the same due date; a drop at a row edge never makes a subtask (Vicu-Mobile#143)',
}

const items = (res) => (Array.isArray(res) ? res : (res?.items ?? []))

/** The end of the local day `days` from today, as a date-only due date is stored. */
function dayEnd(days) {
  const d = new Date()
  d.setDate(d.getDate() + days)
  d.setHours(23, 59, 59, 0)
  return d.toISOString().replace('.000Z', 'Z')
}

export default async function run(h) {
  const page = h.page
  await h.resize(1280, 820)
  await h.dismiss()

  const project = await h.api('POST', '/projects', { title: 'SDR list' })
  try {
    const list = items(await h.api('GET', `/projects/${project.id}/views`)).find((v) => v.view_kind === 'list')
    let position = 0
    const make = async (title, due) => {
      const task = await h.api('POST', `/projects/${project.id}/tasks`, { title, ...(due ? { due_date: due } : {}) })
      position += 1000
      await h.api('PUT', `/tasks/${task.id}/position`, { project_view_id: list.id, position })
      return task.id
    }
    const early = await make('SDR yesterday', dayEnd(-1))
    const a = await make('SDR today a', dayEnd(0))
    const b = await make('SDR today b', dayEnd(0))
    const c = await make('SDR today c', dayEnd(0))
    const undated = await make('SDR someday', null)
    const ids = [early, a, b, c, undated]
    const name = new Map([[early, 'early'], [a, 'a'], [b, 'b'], [c, 'c'], [undated, 'undated']])
    const named = (list) => list.map((id) => name.get(id)).join(',')

    const row = (id) => page.locator(`[data-task-id="${id}"]`).first()
    const shown = async () => (await page.evaluate(() => [...document.querySelectorAll('[data-task-id]')].map((el) => Number(el.getAttribute('data-task-id'))))).filter((id) => name.has(id))
    const byPosition = async () => items(await h.api('GET', `/projects/${project.id}/views/${list.id}/tasks?per_page=100`)).sort((x, y) => x.position - y.position).map((t) => t.id)
    const parents = async () => {
      const found = []
      for (const id of ids) if (((await h.api('GET', `/tasks/${id}`)).related_tasks?.parenttask ?? []).length > 0) found.push(id)
      return found
    }
    /** Drops `id` at the top or bottom edge of the row of `target` (4 px in). */
    const dropAtEdge = async (id, target, edge = 'top') => {
      const box = await row(target).boundingBox()
      await h.drag(`[data-task-id="${id}"]`, { x: box.x + box.width / 2, y: edge === 'top' ? box.y + 4 : box.y + box.height - 4 }, { steps: 20, hold: true })
      await h.wait(250)
      await h.capture(`held-${name.get(id)}-${edge}-of-${name.get(target)}`)
      await h.mouseUp()
      await h.wait(1200)
    }
    const noSubtask = async (label) => {
      const made = await parents()
      await h.assert(label, { ok: made.length === 0, detail: named(made) || 'none' })
      for (const id of made) for (const p of (await h.api('GET', `/tasks/${id}`)).related_tasks.parenttask) await h.api('DELETE', `/tasks/${p.id}/relations/subtask/${id}`)
      return made.length === 0
    }
    const open = async (route) => {
      // The window knows the projects and tasks from before this run: a reload starts from the saved
      // cache, F5 reads the page again.
      await h.goto(route)
      await page.reload()
      await h.wait(2000)
      await page.keyboard.press('F5')
      await row(a).waitFor({ timeout: 15000 })
      await h.dismiss()
      await h.wait(600)
    }

    await open(`/project/${project.id}`)
    await h.assert('the list is in date order, then by position', { ok: named(await shown()) === 'early,a,b,c,undated', detail: named(await shown()) })

    // A. The last of the day to the top of the day.
    await dropAtEdge(c, a)
    await h.assert('A: the task is first of its day', { ok: named(await shown()) === 'early,c,a,b,undated', detail: named(await shown()) })
    const saved = (await byPosition()).filter((id) => [a, b, c].includes(id))
    await h.assert('A: the server has that order', { ok: named(saved) === 'c,a,b', detail: named(saved) })
    if (!(await noSubtask('A: no task became a subtask'))) await open(`/project/${project.id}`)
    await h.capture('after-same-day')

    // B. Not past another day.
    const before = named(await shown())
    await dropAtEdge(b, early)
    await h.assert('B: a drop past another day changes nothing', { ok: named(await shown()) === before, detail: named(await shown()) })
    if (!(await noSubtask('B: and makes no subtask'))) await open(`/project/${project.id}`)

    // C. The keyboard: the arrows walk to the row, as a person does (after a drag the row already has
    // the browser's focus, so focusing it from here would tell the list nothing).
    const walkTo = async (id) => {
      await h.key('ArrowUp')
      for (let i = 0; i < ids.length; i++) await h.key('ArrowUp')
      for (let i = (await shown()).indexOf(id); i > 0; i--) await h.key('ArrowDown')
      await h.wait(200)
    }
    await walkTo(b)
    await h.key('Alt+Shift+ArrowUp')
    await h.wait(1200)
    await h.assert('C: Alt+Shift+Up moves it within its day', { ok: named(await shown()) === 'early,c,b,a,undated', detail: named(await shown()) })
    await walkTo(a)
    await h.key('Alt+Shift+ArrowDown')
    await h.wait(400)
    const toast = (await page.locator('[data-toast-kind]').allTextContents()).join(' | ')
    await h.assert('C: past its day it stays and says why', { ok: named(await shown()) === 'early,c,b,a,undated' && toast.includes('different due dates'), detail: toast })

    // D. Today has no order of its own.
    await open('/today')
    await row(c).scrollIntoViewIfNeeded()
    const today = (await shown()).filter((id) => [a, b, c].includes(id))
    await dropAtEdge(today[2], today[0], 'bottom')
    await noSubtask('D: a drop at a row edge on Today makes no subtask')
  } finally {
    await h.api('DELETE', `/projects/${project.id}`).catch(() => {})
  }
}
