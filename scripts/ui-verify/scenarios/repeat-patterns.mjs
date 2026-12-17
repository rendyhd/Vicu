// repeat-patterns (cross-app semantics section 27): repeats on set days. Uses a throwaway project
// "RPTV list" with `RPTV ` tasks and deletes it at the end.
//
//   A. The composer reads "every last working day": the chip, the due date, and the pattern on the
//      server beside Vikunja's monthly repeat.
//   B. The card's Repeat popover: the quick list in order, "Every weekday" from it.
//   C. Custom: weekdays, the three month kinds, the next dates, "first Monday" with the due date moved.
//   D. Completing the task sets the next last working day, and the pattern stays.
//   E. A plain repeat picked over a pattern resets the entry.
export const meta = {
  id: 'RPT',
  wave: 4,
  title: 'Repeat on set days: every weekday, the last working day, the first Monday',
}

const items = (res) => (Array.isArray(res) ? res : (res?.items ?? []))
const pad = (n) => String(n).padStart(2, '0')
const local = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const dueDay = (task) => local(new Date(task.due_date))

// The days, counted here and not by the app.
function lastWorking(year, month) {
  const day = new Date(year, month + 1, 0)
  while (day.getDay() === 0 || day.getDay() === 6) day.setDate(day.getDate() - 1)
  return local(day)
}
function nextLastWorking(from) {
  const here = lastWorking(from.getFullYear(), from.getMonth())
  return here >= local(from) ? here : lastWorking(from.getFullYear(), from.getMonth() + 1)
}
function firstMonday(from) {
  const day = new Date(from)
  while (day.getDay() !== 1 || day.getDate() > 7) day.setDate(day.getDate() + 1)
  return local(day)
}
function dayEnd(days) {
  const d = new Date()
  d.setDate(d.getDate() + days)
  d.setHours(23, 59, 59, 0)
  return d.toISOString().replace('.000Z', 'Z')
}

export default async function run(h) {
  const page = h.page
  const now = new Date()
  await h.resize(1280, 900)
  await h.dismiss()

  const project = await h.api('POST', '/projects', { title: 'RPTV list' })
  const task = async (title) => items(await h.api('GET', `/projects/${project.id}/tasks?per_page=100`)).find((t) => t.title === title)
  /** The pattern the server's preferences carrier holds for a task, null for none. */
  const patternOf = async (id) => {
    for (const carrier of items(await h.api('GET', '/tasks?per_page=50&q=vicu-prefs'))) {
      const m = /<!--\s*vicu-prefs:v1:([A-Za-z0-9_-]+={0,2})\s*-->/.exec(carrier.description ?? '')
      const entry = m && JSON.parse(Buffer.from(m[1], 'base64url').toString('utf8')).entries?.[`repeat_pattern.${id}`]
      if (entry) return entry.value ?? null
    }
    return null
  }
  const until = async (read, pred, ms = 45000) => {
    for (const end = Date.now() + ms; ; await h.wait(1000)) {
      const value = await read()
      if (pred(value) || Date.now() > end) return value
    }
  }
  const row = (id) => page.locator(`[data-task-id="${id}"]`).first()
  const popover = () => page.locator('[popover][aria-label="Repeat"]').last()
  const summary = async () => (await popover().locator('[data-recurrence-summary]').innerText()).split('\n').map((s) => s.trim())

  try {
    const standUp = (await h.api('POST', `/projects/${project.id}/tasks`, { title: 'RPTV stand-up', due_date: dayEnd(0) })).id
    const oneToOne = (await h.api('POST', `/projects/${project.id}/tasks`, { title: 'RPTV one to one', due_date: dayEnd(0) })).id
    const open = async () => {
      await h.goto(`/project/${project.id}`)
      await page.reload()
      await h.wait(2000)
      await page.keyboard.press('F5')
      await row(standUp).waitFor({ timeout: 15000 })
      await h.dismiss()
      await h.wait(600)
    }
    /** Opens a task's card and its Repeat popover. */
    const openRepeat = async (title) => {
      await page.getByText(title, { exact: true }).first().click()
      await h.wait(700)
      await page.locator('button[aria-haspopup="dialog"]', { hasText: /Repeat|Weekdays|First Monday|Last working day/ }).first().click()
      await popover().waitFor({ timeout: 5000 })
      await h.wait(400)
    }
    await open()

    // A. Typed.
    await page.locator('button[aria-label="New task"]').last().click()
    await h.wait(400)
    await page.getByPlaceholder('New task').first().click()
    await h.type('RPTV expenses every last working day', { delay: 15 })
    await h.wait(600)
    await h.capture('composer')
    const chips = await page.evaluate(() => [...document.querySelectorAll('[data-chip-type]')].map((el) => el.textContent.trim()))
    await h.assert('A: the chip names the repeat', { ok: chips.some((c) => c.includes('Last working day')), detail: chips.join(' | ') })
    await page.keyboard.press('Enter')
    const made = await until(() => task('RPTV expenses'), Boolean)
    await h.assert("A: Vikunja's own repeat is monthly", { ok: made?.repeat_mode === 1 && made?.repeat_after === 0, detail: `${made?.repeat_after}/${made?.repeat_mode}` })
    await h.assert('A: due on the last working day', { ok: !!made && dueDay(made) === nextLastWorking(now), detail: made && dueDay(made) })
    const typed = await until(() => patternOf(made.id), Boolean)
    await h.assert('A: the pattern is on the server', { ok: typed?.kind === 'monthly-working' && typed.day === -1, detail: JSON.stringify(typed) })
    await h.dismiss()

    // B. The quick list.
    await openRepeat('RPTV stand-up')
    const rows = (await popover().getByRole('option').allInnerTexts()).map((s) => s.split('\n')[0].trim())
    await h.assert('B: the quick list in order', { ok: rows.join() === 'Daily,Every weekday,Weekly,Monthly,Last working day,Yearly', detail: rows.join(' | ') })
    await h.capture('quick-list')
    await h.axe('[popover][aria-label="Repeat"]')
    await popover().getByRole('option', { name: /Every weekday/ }).click()
    await h.wait(700)
    await h.capture('card-weekdays')
    const daily = await until(() => task('RPTV stand-up'), (t) => t.repeat_after === 86400)
    await h.assert("B: Vikunja's own repeat is daily", { ok: daily.repeat_after === 86400 && daily.repeat_mode === 0 })
    const weekdays = await until(() => patternOf(standUp), Boolean)
    await h.assert('B: the pattern is on the server', { ok: weekdays?.kind === 'weekly' && weekdays.days.join() === '1,2,3,4,5', detail: JSON.stringify(weekdays) })
    await h.dismiss()

    // C. Custom.
    await openRepeat('RPTV one to one')
    await popover().getByRole('button', { name: /^Custom/ }).click()
    await h.wait(400)
    await h.capture('custom-week')
    await popover().getByRole('button', { name: 'Weekdays', exact: true }).click()
    await h.assert('C: Weekdays picks the working week', async () => ({ ok: (await summary())[0] === 'Repeats every weekday', detail: (await summary()).join(' / ') }))
    await h.capture('custom-weekdays')
    await popover().getByRole('radio', { name: 'Month', exact: true }).click()
    await h.wait(250)
    await h.capture('custom-date')
    await h.axe('[popover][aria-label="Repeat"]')
    await popover().getByRole('radio', { name: 'Working day' }).click()
    await h.wait(250)
    await h.capture('custom-working')
    await h.assert('C: the last working day in words', async () => ({ ok: (await summary())[0] === 'Repeats every month on the last working day', detail: (await summary()).join(' / ') }))
    await popover().getByRole('radio', { name: 'Day of week' }).click()
    await popover().getByRole('button', { name: 'First', exact: true }).click()
    await popover().getByRole('button', { name: 'Monday' }).click()
    await h.wait(250)
    await h.capture('custom-weekday')
    await h.assert('C: the first Monday, the next dates and the moved due date', async () => {
      const lines = await summary()
      return { ok: lines[0] === 'Repeats every month on the first Monday' && lines.some((l) => l.startsWith('Next: ')) && lines.some((l) => l.startsWith('The due date moves to ')), detail: lines.join(' / ') }
    })
    await h.assert('C: the panel is inside the window', async () => {
      const box = await popover().boundingBox()
      return { ok: box.y >= 0 && box.y + box.height <= 900, detail: `${Math.round(box.y)} to ${Math.round(box.y + box.height)}` }
    })
    await popover().getByRole('button', { name: 'Save' }).click()
    await h.wait(700)
    await h.capture('card-first-monday')
    const monday = await until(() => task('RPTV one to one'), (t) => t.repeat_mode === 1)
    await h.assert('C: the due date is the first Monday', { ok: dueDay(monday) === firstMonday(now), detail: dueDay(monday) })
    const first = await until(() => patternOf(oneToOne), Boolean)
    await h.assert('C: the pattern is on the server', { ok: first?.kind === 'monthly-weekday' && first.week === 1 && first.weekday === 1, detail: JSON.stringify(first) })
    await h.dismiss()

    // D. Completed: the next last working day.
    await row(made.id).locator('[role="checkbox"]').first().click()
    const next = await until(() => task('RPTV expenses'), (t) => t.due_date !== made.due_date)
    const from = new Date(made.due_date)
    await h.assert('D: due on the next last working day', { ok: !next.done && dueDay(next) === lastWorking(from.getFullYear(), from.getMonth() + 1), detail: dueDay(next) })
    await h.assert('D: the pattern stays', async () => (await patternOf(made.id))?.kind === 'monthly-working')
    await h.wait(5500)

    // E. Back to a plain repeat.
    await openRepeat('RPTV stand-up')
    await h.capture('quick-list-picked')
    await popover().getByRole('option', { name: /^Daily/ }).click()
    const reset = await until(() => patternOf(standUp), (p) => p === null)
    await h.assert('E: a plain repeat resets the pattern', { ok: reset === null, detail: JSON.stringify(reset) })
    await h.dismiss()
  } finally {
    await h.api('DELETE', `/projects/${project.id}`).catch(() => {})
  }
}
