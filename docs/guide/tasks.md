---
title: Work with tasks
nav: Work with tasks
description: Everything in a Vicu task: dates, reminders, repeats, priority, labels, notes, subtasks, files, completing and undoing, deleting and working on many tasks at once.
lead: A task card holds everything about one task. This page walks through each part and how to change many tasks at once.
---

## In short

- **Open a task** to see its card. Set properties show as chips; unset ones are quiet buttons you can click to add.
- **The When panel** sets every date and time in one place. Type a date in your own words, or pick one.
- **Complete with the checkbox.** The task stays for a few seconds, and **Undo** brings it back.
- **Notes are rich text.** You can paste or type Markdown and it becomes formatting.
- **Select several tasks** to schedule, move, label, complete or delete them together.

## Open and close a task

### On the desktop {desktop}

Click a task, or press <kbd>Enter</kbd> on a focused row. The row grows into a card inside the list. Edits save as you go.

- <kbd>Esc</kbd> closes the card and saves.
- <kbd>Ctrl</kbd>+<kbd>Enter</kbd> saves and closes (<kbd>Cmd</kbd> on a Mac).
- <kbd>Enter</kbd> in the title moves to the notes.

![A task card on the desktop](screen:desktop-card.webp "Chips for what is set, quiet buttons for the rest.")

### On a phone {phone}

Tap a task. A sheet opens over the list with an editable headline, the notes, and the properties in one card. Properties you have not set sit under **Add**. Pull the sheet down to close it. It saves as you type.

![The task editor on iPhone](screen:ios-task-editor-light.webp)

## Dates and the When panel

Choose the date chip, or the date button on a phone, to open the **When** panel. It sets every date and time:

- Type a date in your own words, such as `friday` or `in 3 days`.
- Use the quick choices, which name the coming weekdays.
- Pick from the month calendar. On the desktop, use the arrow keys, <kbd>Home</kbd>, <kbd>End</kbd> and <kbd>Page Up</kbd> or <kbd>Page Down</kbd>. The week starts on Monday.
- Choose a time. A custom time applies when you press <kbd>Enter</kbd>.

![The When panel](screen:crop-when.webp)

On a phone, the editor also has one-tap **Today**, **Tomorrow**, **This weekend** and **Next week** buttons, with **Undo**.

A date without a time counts as the end of that day and shows without a time. A date with a time keeps it. On the desktop you can press <kbd>Ctrl</kbd>+<kbd>T</kbd> to set the due date to today.

Dates read the same everywhere: Today, Tomorrow, weekdays, then dates in your system's format. Chips say the word and the date for nearby days, such as "Today, 7 Oct".

If a task has a time block, which is a start and end time on one day, it shows as a time range. See [Plan your day](guide:plan).

## Reminders

Choose the bell to add a reminder. A reminder can be an exact time, or relative to a date, such as "1 hour before" the due date. On the desktop you can count from the due, start or end date.

### Default reminder

You can have Vicu add a reminder to every new task that has a due date and no reminder of its own. It applies to the composer, Quick Entry, pasted lines and voice. It never changes existing tasks.

Set it in **Settings, Notifications, Default reminder** on the desktop, or on the Notifications tab on a phone. You choose off, at the due time, or a time before. With a time block, it goes by the block's start.

### Place reminders

A phone can remind you when you arrive at or leave a place. {phone}

- Save places in **Settings, Notifications, Places** on the phone, or with **Save as place**. Only the place's name syncs. Where it is stays on that phone.
- On a task, choose **At a location...** in the reminder menu, then pick a place, a searched address or where you are now, and a radius of 100, 200 or 500 meters.
- Vicu needs location access set to **Always**, and explains this first.

On the desktop you can read your places in **Settings, Notifications** and set a reminder at one with **At a place**. Only phones fire place reminders. Typing `when I get home` in quick add sets one for a saved place.

### When a reminder fires

On a phone, the notification has **Mark Complete** and **Snooze 15 min**. On the desktop, a notification brings Vicu forward when you click it. Reminders for tasks done or deleted on another device do not ring.

## Repeats

Choose the repeat chip, or type `every friday`, `every 3 days` or `daily` in quick add. Any interval works. Completing a repeating task moves its dates to the next time. **Undo** puts the dates back.

The list has the common repeats, such as **Every weekday** and **Last working day** of the month. **Custom** has the rest:

- **Weeks**: pick one or more days, such as Monday and Thursday.
- **Months**: pick a date or the last day, a day of the week such as the first Monday, or the first or last working day.

The panel shows the next three dates. If the task is not due on one of those days, its due date moves to the first one. Working days are Monday to Friday; Vicu does not know public holidays.

> Vikunja itself cannot repeat on set days. The days you pick are yours: when the task is completed in Vikunja's web app, or by someone you share the project with, it moves by a plain day, week or month instead.

## Priority

Choose the priority chip. Priority shows as a dot at the right of the task: yellow for low, light orange for medium, dark orange for high and red for urgent. The name shows next to the dot where you choose it, and to screen readers.

On the desktop, **Settings, General, What does urgent mean?** decides the top action in the right-click menu: Schedule for Today, or Mark Important.

## Labels

Choose the label chip to add labels. On the phone, you can create a label right from the picker. A drag onto a label in the sidebar also applies it on the desktop. See [Projects and labels](guide:projects#labels).

## Notes

Notes are rich text. You can use links, checklists, bold and italic, lists, and pasted images. Notes are saved in Vikunja's own format, so other Vikunja apps show them too.

### Markdown

Markdown you paste becomes formatting, and typing it formats as you go: headings, quotes, lists, `[ ]` checklists, dividers, bold, italic, strikethrough, code and `[text](url)` links.

- Press <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>V</kbd> to paste without conversion. {desktop}
- On iPhone, pasted Markdown stays plain text for now. Typing it works. {ios}

### Long notes

A long note folds at about half the visible height, with **Show all**. On the desktop, <kbd>Alt</kbd>+<kbd>Up</kbd> and <kbd>Alt</kbd>+<kbd>Down</kbd> move a list line up or down. On a phone, the toolbar has the same, and **Copy notes** is in the menu.

### Images

Paste an image into the notes on the desktop and on Android. On the desktop you can also paste it while typing the title: it goes into the notes and uploads, and you keep typing. On iPhone, use **Add image**. Click or tap a picture in the notes, or an image attachment, to open the viewer:

- Fit the image or see it at its own size.
- Press <kbd>Left</kbd> and <kbd>Right</kbd> to go through the task's images.
- On the desktop, **Copy** (or Ctrl+C, Cmd+C on a Mac) puts the image on the clipboard, ready to paste anywhere.
- **Open in default app** and **Save** are there too.

HEIC and TIFF images open in your default app instead.

## Subtasks and checklists

Add subtasks in the task card. Add several in a row. Click a subtask's title to rename it. Right-click it, or use its **More** button, for **Open subtask**, **Rename**, the moves, **Duplicate**, **Remove from parent** and **Delete subtask**. **Open subtask** opens it as its own card. **Duplicate** copies it as a subtask of the same task, right after the original. Deleting asks whether to delete nested subtasks too, when you have confirmation on.

The subtasks of a task work well as a list of their own, such as a shopping list per store that two people share. The header above them says how many are done, for example **Subtasks · 2 of 7**.

### Make an existing task a subtask

A task you already have can go under another task:

- **Make subtask of...** in a task's menu (right-click a task, or several selected tasks) or in the card's **More** menu. Pick the parent from the tasks of the same project, or type to find a task in any project.
- **Add existing task**, the button at the end of the card's subtask field, does the same the other way round: pick a task to put under this one.
- On the desktop, drag a task onto the middle of another task. The task under the pointer is outlined and the dragged task says whose subtask it becomes. Drop it on the top or bottom edge of a task to reorder instead.
- On a phone, **Make subtask of...** is in a task's menu.

A task has one parent: moving it under a new parent takes it out of the old one. When the parent is in another project, the task moves to that project too. Its own subtasks go with it. A task cannot go under one of its own subtasks. **Undo** in the message puts everything back.

**Remove from parent** in a subtask's menu, or in the task menu of a task that has a parent, makes it a task of its own again in the same project.

You can also drag it out. On the desktop, drag a subtask by its grip out of the open card and let go anywhere outside it. With **Expandable** subtasks, drag a subtask row onto a place in the list, and it lands there. The chip next to the pointer says **Out of** and the parent's name when letting go will take it out. On a phone, press and hold a subtask in the task sheet, then move it onto the drop zone that appears where **Complete** was. **Undo** in the message puts it back.

On the desktop, **Settings, General, Subtasks in task lists** chooses whether subtasks show **Inside task** or are **Expandable** in lists.

To change the order of subtasks, drag the grip that appears on hover, or use **Move to top**, **Move up**, **Move down** and **Move to bottom** in the row's menu (**Alt+Shift+Up** and **Alt+Shift+Down** on a focused subtask). On a phone, press and hold. The order is kept on the server, in the project's table view, so everyone who shares the project sees the same order. You need permission to change the project to move subtasks. A subtask in another project than its task stays where it is.

The sort button in the subtask header has:

- **Sort A to Z** and **Done to the end**, which put the list in that order for everyone.
- **Keep done at the end**, which shows done subtasks under a **Done** heading, and **Hide done**, which leaves them out with a line such as **3 done** to show them. These two are your own choice for that task, synced to your other devices.

A subtask you add in Vicu goes to the end of the list. One added in another app, such as Vikunja's own web app, comes first until you move it.

A subtask you tick while the card is open stays where it is until you open the card again.

The field that adds a subtask also finds one: as you type, the subtasks that match are listed under it. A done one has **Untick**, which brings it back instead of adding it twice. **Enter** still adds what you typed. **Find** in the subtask header shows only the subtasks that match; **Escape** closes it.

While a task's card is open, Vicu reads the task and the order of its subtasks again every 15 seconds, so what someone else adds or ticks shows up. It waits while you are typing in the card or dragging a subtask. On a shared project, a subtask someone else adds while the card is open shows their name after its title.

A checklist in the phone's quick add becomes subtasks.

## Attachments

Add files from the attachment button. Any file type works. Each file offers **Open** and **Save**, and the phone adds **Share**. Deleting a file asks first.

Files you add while offline wait in the queue and upload when the server is back. The attachment list shows what is waiting, with **Retry** and **Remove**. Images land at the end of the notes.

## Comments and assignees

Every task has a **Comments** button. In shared projects you can also assign people. See [Work with others](guide:collaboration).

## Complete, undo and delete

### Complete

Tick the checkbox, or press <kbd>Space</kbd> on a focused row. The task stays in its list, shown as done, for 5 seconds, and longer while your pointer, finger or keyboard focus is on it. Then it collapses. Collapsed tasks share one **Completed** or "3 completed" message with **Undo**, which stays for 6 seconds. Leaving the list collapses everything at once.

The desktop can play a sound on completion. Choose the file, reset it or press **Play** in **Settings, General**.

On the desktop, <kbd>Ctrl</kbd>+<kbd>K</kbd> completes the selected task. With a card open, it completes and closes.

### Delete

Choose **Delete** in the task's menu, or select it and press <kbd>Delete</kbd>. With **Confirm before deleting** on in **Settings, General**, Vicu asks first.

### Duplicate and templates

Duplicate and **Save as template** are in the task's menu. See [Add tasks](guide:capture#reuse-a-task).

## Select several tasks

### On the desktop {desktop}

Click with <kbd>Shift</kbd> or <kbd>Ctrl</kbd> to select a range or add single tasks. <kbd>Ctrl</kbd>+<kbd>A</kbd> selects all. A bar appears to schedule, complete, move, label or delete the whole selection. **Assign** shows when every task is in a shared project you may edit.

Right-click for the same actions with their shortcut hints.

### On a phone {phone}

Select tasks, and the selection's menu has the actions for all of them: **Copy titles**, **Duplicate**, and **Assign...** when every task is in a shared project.

## Move, drag and reorder

On the desktop, drag a task to reorder it, onto a project in the sidebar to move it, onto a label to apply it, or onto a section. On a phone, press and hold a task and drag.

You can also move a task with the keyboard. See [Projects and labels](guide:projects#task-order).

## Row density

**Settings, General, Appearance, Task rows** has two choices:

- **Compact** shows one title line per row. This is the default.
- **Comfortable** shows up to three title lines and a line of notes.

## Swipe actions {phone}

Swipe right to complete a task and left to open the **When** panel. In **Settings, Gestures** you can choose each side from **Complete**, **Choose when**, **Due today**, **Due tomorrow**, **Mark urgent**, **Move to project**, **Delete** and **Nothing**. Delete always asks first.

![Swipe actions on Android](screen:android-swipe-light.webp)

## Print {desktop}

Press <kbd>Ctrl</kbd>+<kbd>P</kbd>, or use **File, Print**, to print the list or task you are looking at.

## Related

- [Add tasks](guide:capture)
- [Quick add](guide:quick-add)
- [Smart lists](guide:lists)
- [Projects and labels](guide:projects)
- [Work with others](guide:collaboration)
