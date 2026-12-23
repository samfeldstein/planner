<!--
  The edit sheet: the whole form for one todo, or for a new one (the + button, or planner:new). A new todo is only
  created on Save or Done; Cancel or tapping outside discards it.
  Nothing is focused on open unless the opener asks (the + button, so the keyboard comes up).
  The form is uncontrolled: open() fills the controls, submit() reads them, and nothing here binds to one. State holds
  only what is shown around them.
-->
<script>
  import { flushSync, onMount } from 'svelte';
  import { addDays, thisWeekend, weekday } from '../js/core/date.js';
  import { editPatch, presetRule, repeatChoice } from '../js/core/edit.js';
  import { findGroupByName, sortGroups } from '../js/core/model.js';
  import { effectiveDue } from '../js/core/recur.js';
  import { WEEK_ORDER, shortDate, weekdayName } from '../js/ui/format.js';
  import * as keyboardFit from '../js/ui/keyboard-fit.js';

  const NEW_GROUP = '__new__';
  const typing = () => Boolean(document.activeElement?.matches('input, select, textarea, [contenteditable]'));

  let { store, clock } = $props();

  let sheet;
  let form;
  let titleEl;
  let fields; // the form's controls, by id
  // The todo being edited, or a draft with no id for a new one. A copy, not the store's record: its due is the date the
  // list shows (a missed daily reads as today), so the sheet opens on that date and a save compares against it.
  let editing = null;
  // Whether the ticked weekdays are the user's or the todo's own. While they aren't, the sheet ticks the due date's
  // weekday itself and that tick follows the date. One rule sets it, so a tap that leaves a box ticked changes only
  // that box: see open and onFormChange. (Two finer rules were tried and each got some order of taps wrong.)
  let daysTouched = false;
  let chipsDay; // the day the due chips were last read against: today, until onDayChange has caught up

  let isNew = $state(false);
  let dateText = $state('Date…');
  let repeat = $state('never'); // the Repeat choice, as last read from the form
  let groups = $state.raw([]); // as of the last open
  let namingGroup = $state(false);
  let error = $state.raw({ text: '', onGroupName: false });
  let saving = $state(false);

  const radio = (name) => form.querySelector(`input[name="${name}"]:checked`).value;
  const setRadio = (name, value) => { form.querySelector(`input[name="${name}"][value="${value}"]`).checked = true; };
  const weekdayBoxes = () => [...form.querySelectorAll('input[name="weekday"]')];
  const title = () => titleEl.textContent.replace(/\s*\n\s*/g, ' ').trim();

  function dueValue(today = clock.today()) {
    const which = radio('due');
    if (which === 'today') return today;
    if (which === 'tomorrow') return addDays(today, 1);
    if (which === 'weekend') return thisWeekend(today);
    return fields.dateInput.value || today;
  }

  function chosenRecur() {
    const freq = radio('repeat');
    if (freq === 'never') return null;
    if (presetRule(freq)) return presetRule(freq);
    if (freq === 'weekly') {
      const days = weekdayBoxes().filter((b) => b.checked).map((b) => Number(b.value));
      return { freq, weekdays: days.length ? days : [weekday(dueValue())] };
    }
    if (freq === 'interval') return { freq, n: intervalCount(), unit: fields.intervalUnit.value };
    return { freq };
  }

  const intervalCount = () => Math.min(365, Math.max(1, Math.floor(Number(fields.intervalN.value)) || 1));

  function refreshRepeat() {
    repeat = radio('repeat');
    if (repeat !== 'weekly' || daysTouched) return;
    const day = weekday(dueValue());
    for (const b of weekdayBoxes()) b.checked = Number(b.value) === day;
  }

  // Every error reset also clears the group name field's invalid mark (set only for "Name the group."). Always a new
  // object, so the same message shown twice is written again and VoiceOver can read it again.
  function showError(text, { onGroupName = false } = {}) {
    error = { text, onGroupName };
  }

  function setDate(value) {
    fields.dateInput.value = value ?? '';
    dateText = value ? shortDate(value) : 'Date…';
  }

  function showDue(due) {
    const today = clock.today();
    setDate(null);
    if (due === today) setRadio('due', 'today');
    else if (due === addDays(today, 1)) setRadio('due', 'tomorrow');
    else if (due === thisWeekend(today)) setRadio('due', 'weekend');
    else { setRadio('due', 'date'); setDate(due); }
  }

  // The Today, Tomorrow and This weekend chips read the clock, so in a sheet left open over midnight they mean new
  // dates. For a new todo, or a date changed in the sheet, that's what they're for. A todo whose date is unchanged
  // keeps it (a missed daily's is always today): the sheet shows that date again as the new day has it. A date on the
  // Date chip is fixed and stays. Either way the weekday the sheet ticked itself follows, so the sheet shows what Save
  // will store. (Unchanged goes by the date, so Tomorrow and back to Today is unchanged, and so is a changed date that
  // a midnight brings round to the todo's own.)
  function onDayChange(today) {
    const stored = editing?.id && store.todo(editing.id);
    if (stored) {
      const fixed = radio('due') === 'date' && fields.dateInput.value; // the Date chip with no date in it means today
      const unchanged = !fixed && dueValue(chipsDay) === editing.due;
      editing.due = effectiveDue(stored, today); // in place: a save waiting on a new group holds the same object
      if (unchanged) showDue(editing.due);
    }
    chipsDay = today;
    refreshRepeat();
  }

  // iOS opens the keyboard only for a focus() inside the tap's own handler, so all of this stays synchronous.
  function open(stored, { focus = false } = {}) {
    const todo = { ...stored, due: effectiveDue(stored, clock.today()) };
    editing = todo;
    isNew = !todo.id;
    daysTouched = Boolean(todo.recur?.weekdays?.length);
    form.reset();
    showError('');
    fields.newGroup.value = '';

    titleEl.textContent = todo.title;
    fields.priority.checked = todo.priority === 1;
    showDue(todo.due);
    setRadio('repeat', repeatChoice(todo.recur));
    for (const b of weekdayBoxes()) b.checked = todo.recur?.weekdays?.includes(Number(b.value)) ?? false;
    if (todo.recur?.freq === 'interval') {
      fields.intervalN.value = todo.recur.n;
      fields.intervalUnit.value = todo.recur.unit;
    }
    refreshRepeat();
    groups = sortGroups(store.groups());
    namingGroup = false;
    flushSync(); // draws the group options, so one can be chosen

    fields.group.value = todo.groupId ?? '';
    if (fields.group.value !== (todo.groupId ?? '')) fields.group.value = '';

    sheet.showModal(); // focus lands on the dialog itself (autofocus), so no keyboard opens
    if (focus) titleEl.focus();
  }

  function close() {
    if (sheet.open) sheet.close();
  }

  async function submit(e) {
    e.preventDefault();
    const todo = editing;
    if (saving || !todo) return;
    const name = title();
    if (!name) { showError('Add a task name.'); flushSync(); titleEl.focus(); return; }
    showError('');
    saving = true;
    try {
      let groupId = fields.group.value || null;
      if (groupId === NEW_GROUP) {
        const groupName = fields.newGroup.value;
        if (!groupName.trim()) {
          showError('Name the group.', { onGroupName: true });
          flushSync(); // the field is marked invalid before it takes focus
          fields.newGroup.focus();
          return;
        }
        // A name that's already a group (any case) means that group. A retry after a failed save lands here too,
        // reusing the group the first try made.
        groupId = (findGroupByName(store.groups(), groupName) ?? await store.addGroup(groupName)).id;
      }
      const due = dueValue();
      const recur = chosenRecur();
      const priority = fields.priority.checked ? 1 : 0;

      if (!todo.id) {
        await store.addTodo({ title: name, groupId, priority, due, recur });
        close();
        return;
      }

      // Send only what changed, so editing a title never re-snaps a pushed-off due date.
      const patch = editPatch(todo, { title: name, groupId, priority, due, recur });
      if (!Object.keys(patch).length) { close(); return; }
      await store.updateTodo(todo.id, patch);
      close();
    } catch (err) {
      showError(err.message || "Couldn't save. Try again.");
    } finally {
      saving = false;
    }
  }

  async function remove() {
    const todo = editing;
    if (!todo) return;
    try {
      await store.deleteTodo(todo.id);
      close();
    } catch {
      showError("Couldn't delete. Try again.");
    }
  }

  // A new todo is due today.
  const openNew = ({ title = '', focus = false } = {}) =>
    open({ title, due: clock.today(), groupId: null, priority: 0, recur: null }, { focus });

  // Return, but not Safari's Enter that ends a composition (keyCode 229).
  const isReturn = (e) => e.key === 'Enter' && !e.isComposing && e.keyCode !== 229;

  // Return (the keyboard's check mark) in the todo's name or a new group's name closes the keyboard and leaves the
  // sheet open, so the date and the rest can be set without the keyboard in the way; Save or Done saves. Focus goes to
  // the sheet itself, not the body, so it stays inside the sheet for a keyboard or VoiceOver user. The name is an
  // editable div, which can keep its caret (and with it the keyboard) after focus has left, so the selection goes too.
  function onReturnKey(e) {
    if (!isReturn(e)) return;
    e.preventDefault();
    sheet.focus({ preventScroll: true });
    getSelection()?.removeAllRanges();
  }

  function onGroupChange() {
    showError(''); // also clears the name field's invalid mark
    namingGroup = fields.group.value === NEW_GROUP;
    flushSync(); // a hidden field can't take focus
    if (namingGroup) fields.newGroup.focus();
  }

  function onFormChange(e) {
    // After a tap that leaves a box ticked, every ticked day is the user's, the sheet's earlier tick included. With
    // the last one unticked none is, so the sheet ticks the date's weekday again; that goes for a todo's saved day too.
    if (e.target.name === 'weekday') daysTouched = weekdayBoxes().some((b) => b.checked);
    if (e.target.name === 'due' || e.target.name === 'repeat' || e.target.name === 'weekday') refreshRepeat();
  }

  function openPicker() {
    try { fields.dateInput.showPicker?.(); } catch { /* the tap opens it natively */ }
  }

  function onDateChange() {
    setDate(fields.dateInput.value || null);
    if (fields.dateInput.value) setRadio('due', 'date');
    refreshRepeat();
  }

  // With the keyboard up, iOS can spend the first tap on Save or Done just closing the keyboard:
  // the sheet grows back to full height as it closes, the button moves, and the click never lands.
  // So a tap (not a drag) on either button while a field has focus submits on touchend instead.
  function submitOnTap(btn) {
    let start = null;
    btn.addEventListener('touchstart', (e) => {
      const t = e.touches[0];
      start = typing() && e.touches.length === 1 ? { x: t.clientX, y: t.clientY } : null;
    }, { passive: true });
    btn.addEventListener('touchend', (e) => {
      const t = e.changedTouches[0];
      const tapped = start && Math.hypot(t.clientX - start.x, t.clientY - start.y) < 10;
      start = null;
      if (!tapped) return;
      e.preventDefault(); // no click follows, so the field keeps focus until the save closes the sheet
      form.requestSubmit();
    });
    btn.addEventListener('touchcancel', () => { start = null; });
  }

  onMount(() => {
    fields = form.elements;

    document.addEventListener('planner:edit', (e) => {
      const todo = store.todo(e.detail.id);
      if (todo) open(todo);
    });
    document.addEventListener('planner:new', (e) => openNew(e.detail ?? {})); // detail: { title, focus }

    // The round + button: an empty sheet with the name field focused.
    document.getElementById('addBtn').addEventListener('click', () => {
      if (!sheet.open) openNew({ focus: true });
    });

    // On the dialog itself, not Svelte's shared listener: iOS may send no click for a tap on a plain element that has
    // no listener of its own.
    sheet.addEventListener('click', (e) => { if (e.target === sheet) close(); });
    // The close event comes a moment after close(), so a sheet reopened in between keeps its todo.
    sheet.addEventListener('close', () => { if (!sheet.open) editing = null; });

    chipsDay = clock.today();
    clock.on(onDayChange);

    keyboardFit.init({ typing });
  });
</script>

<dialog bind:this={sheet} id="sheet" aria-labelledby="sheetTitle" tabindex="-1" autofocus>
  <form bind:this={form} id="sheetForm" class="sheet-body" novalidate onsubmit={submit} onchange={onFormChange}>
    <header class="sheet-head">
      <h2 id="sheetTitle">{isNew ? 'New todo' : 'Edit todo'}</h2>
      <button type="button" id="sheetDone" class="text-btn" onclick={() => form.requestSubmit()} {@attach submitOnTap}>Done</button>
    </header>

    <section>
      <!-- A contenteditable div, not a form field, so iOS has nothing to offer AutoFill Contact on. -->
      <!-- svelte-ignore a11y_interactive_supports_focus (contenteditable is focusable) -->
      <div bind:this={titleEl} id="todoText" class="todo-text" contenteditable="plaintext-only" role="textbox" aria-label="Todo"
           data-placeholder="What needs doing?" spellcheck="false" autocorrect="off"
           autocapitalize="sentences" enterkeyhint="done"
           oninput={() => showError('')} onkeydown={onReturnKey}></div>
    </section>

    <section>
      <fieldset class="chips">
        <legend class="vh">Due</legend>
        <label class="chip"><input type="radio" name="due" value="today" checked><span>Today</span></label>
        <label class="chip"><input type="radio" name="due" value="tomorrow"><span>Tomorrow</span></label>
        <label class="chip"><input type="radio" name="due" value="weekend"><span>This weekend</span></label>
        <label class="chip chip-date"><input type="radio" name="due" value="date"><span id="dateLabel">{dateText}</span>
          <input type="date" id="dateInput" aria-label="Choose due date" onclick={openPicker} onchange={onDateChange}></label>
      </fieldset>
    </section>

    <section>
      <fieldset class="field">
        <legend>Repeat</legend>
        <div class="seg seg-4">
          <label><input type="radio" name="repeat" value="never" checked><span>Never</span></label>
          <label><input type="radio" name="repeat" value="daily"><span>Daily</span></label>
          <label><input type="radio" name="repeat" value="weekdays"><span>Weekdays</span></label>
          <label><input type="radio" name="repeat" value="weekends"><span>Weekends</span></label>
          <label><input type="radio" name="repeat" value="weekly"><span>Weekly</span></label>
          <label><input type="radio" name="repeat" value="monthly"><span>Monthly</span></label>
          <label><input type="radio" name="repeat" value="yearly"><span>Yearly</span></label>
          <label><input type="radio" name="repeat" value="interval"><span>Every…</span></label>
        </div>
      </fieldset>
    </section>

    <section>
      <fieldset id="weekdays" class="chips" hidden={repeat !== 'weekly'}>
        <legend class="vh">Repeat on</legend>
        {#each WEEK_ORDER as n}
          <label class="chip"><input type="checkbox" name="weekday" value={n}><span>{weekdayName(n)}</span></label>
        {/each}
      </fieldset>
    </section>

    <section>
      <div id="intervalFields" hidden={repeat !== 'interval'}>
        <div class="interval">
          <label class="vh" for="intervalN">Number</label>
          <input id="intervalN" type="number" inputmode="numeric" min="1" max="365" step="1" value="2">
          <label class="vh" for="intervalUnit">Unit</label>
          <select id="intervalUnit"><option value="days">days</option><option value="weeks">weeks</option></select>
        </div>
        <p class="note">Counted from the day you finish it.</p>
      </div>
    </section>

    <section>
      <label class="select-wrap"><span class="vh">Group</span><select id="group" name="group" onchange={onGroupChange}>
        <option value="">No group</option>
        {#each groups as g (g.id)}<option value={g.id}>{g.name}</option>{/each}
        <option value={NEW_GROUP}>New group…</option>
      </select></label>
      <input id="newGroup" type="text" aria-label="New group name" placeholder="Group name" autocomplete="off" maxlength="40" enterkeyhint="done"
             hidden={!namingGroup} aria-invalid={error.onGroupName ? 'true' : undefined}
             aria-describedby={error.onGroupName ? 'formError' : undefined}
             oninput={() => showError('')} onkeydown={onReturnKey}>
    </section>

    <section>
      <label class="chip"><input type="checkbox" id="priority" name="priority"><span>Top priority</span></label>
    </section>

    <p id="formError" class="error" role="alert" hidden={!error.text}>{#key error}{error.text}{/key}</p>

    <div class="sheet-actions">
      <button type="submit" id="submitBtn" class="primary" disabled={saving} {@attach submitOnTap}>Save</button>
      <button type="button" id="deleteBtn" class="text-btn danger" hidden={isNew} onclick={remove}>Delete</button>
      <button type="button" id="cancelBtn" class="text-btn" hidden={!isNew} onclick={close}>Cancel</button>
    </div>
  </form>
</dialog>
