// gathered-reorder (rendyhd/Vicu-Mobile#143, cross-app semantics 12.7): the lists that gather tasks
// from projects show tasks that tie in the order of their project, and a drag there is a drag in the
// project. Uses the throwaway projects "GTR one" and "GTR two", the label "gtr"
// and the custom list "GTR list", deleted at the end.
//
//   A. Today, Upcoming, Anytime and the label list the tasks as the project does.
//   B. A drag on Today changes the order there, on the server and in the project.
//   C. A row of another project or due at another time does not take the task, and nothing becomes a subtask.
//   D. Alt+Shift+Up on Today moves a row one place.
//   E. A drag in Upcoming, Anytime (undated tasks), the label's list and a custom list.
//   F. An order changed in the project shows on Today.
export const meta = {
  id: 'GTR',
  wave: 4,
  title: 'Today, Upcoming, Anytime and labels follow the project order, and a drag there changes it (Vicu-Mobile#143)',
}

const items = (res) => (Array.isArray(res) ? res : (res?.items ?? []))

const LIST_ID = 'gtr-list'

/** The end of the local day `days` from today, as a date-only due date is stored. */
function dayEnd(days) {
  const d = new Date()
  d.setDate(d.getDate() + days)
  d.setHours(23, 59, 59, 0)
  return d.toISOString().replace('.000Z', 'Z')
}

export default async function run(h) {
  const page = h.page
  await h.resize(1280, 900)
  await h.dismiss()

  for (const old of items(await h.api('GET', '/projects?per_page=200'))) if (/^GTR (one|two)$/.test(old.title)) await h.api('DELETE', `/projects/${old.id}`)
  const one = await h.api('POST', '/projects', { title: 'GTR one' })
  const two = await h.api('POST', '/projects', { title: 'GTR two' })
  const label = await h.api('POST', '/labels', { title: 'gtr' })
  try {
    const listOf = async (project) => items(await h.api('GET', `/projects/${project.id}/views`)).find((v) => v.view_kind === 'list').id
    const lists = new Map([[one.id, await listOf(one)], [two.id, await listOf(two)]])
    const name = new Map()
    const ids = {}
    // Positions run against the ids, so a list that does not know them shows another order.
    const make = async (project, title, due, position) => {
      const task = await h.api('POST', `/projects/${project.id}/tasks`, { title: `GTR ${title}`, ...(due ? { due_date: due } : {}) })
      await h.api('PUT', `/tasks/${task.id}/position`, { project_view_id: lists.get(project.id), position })
      await h.api('POST', `/tasks/${task.id}/labels`, { label_id: label.id })
      name.set(task.id, title)
      ids[title] = task.id
    }
    await make(one, 'late', dayEnd(-1), 9000)
    // Due today at a time: in the same group as a, b and c, and not at the same date.
    await make(one, 'timed', dayEnd(0).replace(':59:59Z', ':00:00Z'), 9500)
    await make(one, 'c', dayEnd(0), 3000)
    await make(one, 'b', dayEnd(0), 2000)
    await make(one, 'a', dayEnd(0), 1000)
    await make(two, 'other', dayEnd(0), 1000)
    await make(one, 'n3', dayEnd(1), 6000)
    await make(one, 'n2', dayEnd(1), 5000)
    await make(one, 'n1', dayEnd(1), 4000)
    await make(one, 'u2', null, 8000)
    await make(one, 'u1', null, 7000)

    const row = (title) => page.locator(`[data-task-id="${ids[title]}"]`).first()
    const shown = async (...only) =>
      (await page.evaluate(() => [...document.querySelectorAll('[data-task-id]')].map((el) => Number(el.getAttribute('data-task-id')))))
        .map((id) => name.get(id))
        .filter((title) => title && (only.length === 0 || only.includes(title)))
        .join(',')
    const saved = async (...only) =>
      items(await h.api('GET', `/projects/${one.id}/views/${lists.get(one.id)}/tasks?per_page=100`))
        .sort((x, y) => x.position - y.position)
        .map((t) => name.get(t.id))
        .filter((title) => only.includes(title))
        .join(',')
    const is = async (text, got, want) => h.assert(text, { ok: got === want, detail: got })
    /** Waits until the list shows this order (positions come in a request of their own). */
    const settled = async (want, ...only) => {
      for (let i = 0; i < 40 && (await shown(...only)) !== want; i++) await h.wait(250)
      return shown(...only)
    }
    const drop = async (title, target, edge, shot) => {
      await row(title).scrollIntoViewIfNeeded()
      await row(target).scrollIntoViewIfNeeded()
      const [view, from] = [page.viewportSize() ?? { height: 900 }, await row(title).boundingBox()]
      // A row scrolled out of view would not be picked up, and "nothing changed" would mean nothing.
      if (from.y < 60 || from.y + from.height > view.height) throw new Error(`${title} and ${target} do not fit the window together`)
      const box = await row(target).boundingBox()
      await h.drag(`[data-task-id="${ids[title]}"]`, { x: box.x + box.width / 2, y: edge === 'top' ? box.y + 4 : box.y + box.height - 4 }, { steps: 20, hold: true })
      await h.wait(250)
      const held = (await page.locator('text="GTR ' + title + '"').count()) > 1
      if (!held) throw new Error(`${title} was not picked up`)
      if (shot) await h.capture(shot)
      await h.mouseUp()
      await h.wait(1200)
    }
    const open = async (route, title) => {
      await h.goto(route)
      await page.reload()
      await h.wait(2000)
      await page.keyboard.press('F5')
      await row(title).waitFor({ timeout: 20000 })
      await h.dismiss()
      await h.wait(600)
    }

    // A.
    await open(`/tag/${label.id}`, 'a')
    await is('A: the label lists the tasks as the project does', await settled('late,a,b,c,n1,n2,n3,u1,u2', 'late', 'a', 'b', 'c', 'n1', 'n2', 'n3', 'u1', 'u2'), 'late,a,b,c,n1,n2,n3,u1,u2')
    await open('/anytime', 'a')
    await is('A: Anytime too', await settled('late,a,b,c,n1,n2,n3,u1,u2', 'late', 'a', 'b', 'c', 'n1', 'n2', 'n3', 'u1', 'u2'), 'late,a,b,c,n1,n2,n3,u1,u2')
    await open('/upcoming', 'n1')
    await is('A: Upcoming too', await settled('n1,n2,n3', 'n1', 'n2', 'n3'), 'n1,n2,n3')
    await open('/today', 'a')
    await is('A: Today too', await settled('late,timed,a,b,c,other', 'late', 'timed', 'a', 'b', 'c', 'other'), 'late,timed,a,b,c,other')
    await h.capture('today-before')

    // B.
    await drop('c', 'a', 'top', 'today-held')
    await is('B: Today shows the new order', await shown('a', 'b', 'c'), 'c,a,b')
    await is('B: the server has it', await saved('a', 'b', 'c'), 'c,a,b')
    await h.capture('today-after')
    await open(`/project/${one.id}`, 'a')
    await is('B: the project shows it', await shown('late', 'a', 'b', 'c'), 'late,c,a,b')

    // C.
    await open('/today', 'a')
    await settled('late,c,a,b,other', 'late', 'a', 'b', 'c', 'other')
    await drop('b', 'other', 'bottom', 'today-other-project')
    await drop('a', 'timed', 'top', 'today-other-time')
    await is('C: a row of another project or time does not take it', await shown('late', 'timed', 'a', 'b', 'c', 'other'), 'late,timed,c,a,b,other')
    for (const title of ['a', 'b']) {
      const task = await h.api('GET', `/tasks/${ids[title]}`)
      await h.assert(`C: ${title} keeps its project and date and has no parent`, {
        ok: task.project_id === one.id && Date.parse(task.due_date) === Date.parse(dayEnd(0)) && (task.related_tasks?.parenttask ?? []).length === 0,
        detail: `${task.project_id} ${task.due_date}`,
      })
    }

    // D. The arrows walk to the row, as a person does.
    const walkTo = async (title) => {
      for (let i = 0; i < 80; i++) {
        const focused = await page.evaluate(() => Number(document.activeElement?.closest('[data-task-id]')?.getAttribute('data-task-id') ?? 0))
        if (focused === ids[title]) return
        await h.key(i < 40 ? 'ArrowUp' : 'ArrowDown')
      }
    }
    await walkTo('b')
    await h.key('Alt+Shift+ArrowUp')
    await h.wait(1200)
    await is('D: Alt+Shift+Up on Today moves it one place', await shown('a', 'b', 'c'), 'c,b,a')
    await is('D: on the server too', await saved('a', 'b', 'c'), 'c,b,a')

    // E.
    await open('/upcoming', 'n1')
    await settled('n1,n2,n3', 'n1', 'n2', 'n3')
    await drop('n3', 'n1', 'top', 'upcoming-held')
    await is('E: a drag in Upcoming', await shown('n1', 'n2', 'n3'), 'n3,n1,n2')
    await is('E: on the server too', await saved('n1', 'n2', 'n3'), 'n3,n1,n2')
    await open('/anytime', 'u1')
    await settled('u1,u2', 'u1', 'u2')
    await drop('u2', 'u1', 'top', 'anytime-held')
    await is('E: undated tasks in Anytime', await shown('u1', 'u2'), 'u2,u1')
    await is('E: on the server too', await saved('u1', 'u2'), 'u2,u1')
    await open(`/tag/${label.id}`, 'a')
    await settled('c,b,a', 'a', 'b', 'c')
    await drop('c', 'a', 'bottom', 'label-held')
    await is('E: a drag in a label', await shown('a', 'b', 'c'), 'b,a,c')
    await is('E: on the server too', await saved('a', 'b', 'c'), 'b,a,c')

    // A custom list by due date and then title: the title decides, so nothing is dragged. By due date
    // alone the tasks of a date are the project's.
    const customList = (filter) => page.evaluate(({ id, projectId, filter }) => window.api.upsertCustomList({
      id, name: 'GTR list', icon: '',
      filter: {
        project_ids: [projectId], project_filter_mode: 'include', add_to_project_id: 0,
        sort_by: 'due_date', order_by: 'asc', due_date_filter: 'all',
        priority_filter: [], label_ids: [], include_done: false, include_today_all_projects: false, ...filter,
      },
    }), { id: LIST_ID, projectId: one.id, filter })
    await customList({})
    await open(`/list/${LIST_ID}`, 'a')
    await is('E: a custom list by due date lists them as the project does', await settled('late,timed,b,a,c,n3,n1,n2,u2,u1', 'late', 'timed', 'a', 'b', 'c', 'n1', 'n2', 'n3', 'u1', 'u2'), 'late,timed,b,a,c,n3,n1,n2,u2,u1')
    await drop('a', 'b', 'top', 'custom-list-held')
    await is('E: a drag in the custom list', await shown('a', 'b', 'c'), 'a,b,c')
    await is('E: on the server too', await saved('a', 'b', 'c'), 'a,b,c')
    await customList({ then_by: [{ sort_by: 'title', order_by: 'desc' }] })
    await open(`/list/${LIST_ID}`, 'a')
    await is('E: with Then by title the title decides', await settled('c,b,a', 'a', 'b', 'c'), 'c,b,a')
    await drop('a', 'c', 'top')
    await is('E: and a drag changes nothing', await shown('a', 'b', 'c'), 'c,b,a')
    await is('E: nor on the server', await saved('a', 'b', 'c'), 'a,b,c')

    // F. In the window, without a reload.
    await h.goto(`/project/${one.id}`)
    await row('a').waitFor({ timeout: 15000 })
    await h.wait(800)
    await drop('c', 'a', 'top')
    await is('F: a drag in the project', await shown('a', 'b', 'c'), 'c,a,b')
    await h.goto('/today')
    await row('a').waitFor({ timeout: 15000 })
    await is('F: shows on Today', await settled('c,a,b', 'a', 'b', 'c'), 'c,a,b')
  } finally {
    await page.evaluate((id) => window.api.deleteCustomList(id), LIST_ID).catch(() => {})
    for (const project of [one, two]) await h.api('DELETE', `/projects/${project.id}`).catch(() => {})
    await h.api('DELETE', `/labels/${label.id}`).catch(() => {})
  }
}
